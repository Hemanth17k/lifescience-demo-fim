# demo_p scan sheets

A printable PDF for one rep (trunk stock plus each hospital consignment location), plus a page of test barcodes. Each stock line has the same data twice: a GS1-128 barcode and a GS1 DataMatrix. Use it to test the ESS and Audit scanners in the Salesforce mobile app. Print it, or scan it off a screen.

- `gen_scan_pdf.js` reads the org with `sf data query --json`. It does not change anything in the org.
- `Tara Mendez Inventory.pdf` is the generated sheet for Tara Mendez (`005ak00000qSYFJAA4`) and contains demo data only.

## Rerun

pdfkit and bwip-js are not repo dependencies. Install them somewhere outside the repo and point `NODE_PATH` at that folder (Git Bash):

```bash
npm i --prefix "$TEMP/scan_pdf" pdfkit bwip-js
cd demo_p_deploy/scan_sheets
NODE_PATH="$TEMP/scan_pdf/node_modules" node gen_scan_pdf.js --user 005ak00000qSYFJAA4 --org Demo
# options: --out "<file>.pdf" (default "<Rep Name> Inventory.pdf" next to the script), --date YYYY-MM-DD (default today, decides "expired")
```

## What is on it

- **Trunk stock – rep.** Each `Location` with `LocationType = 'TRUNK'` and `demo_p_Rep__c` = the user.
- **Hospital consignment – hospital.** Each `CONSIGN` location that the user owns, or whose `demo_p_Account__c` has the user on its account team.
- **Lines.** Stock rows of `demo_p_Non_Serialized_Product__c` at those locations with quantity greater than 0 and a `demo_p_Device` product. This is the object the ESS and Audit match against. Each row links to its `ProductItem`. Expired lines (expiry before `--date`) are shaded pink, except for the white barcode box. Lines expiring within 90 days get an "Expires soon" tag.
- **Test barcodes:**
  - an unknown GTIN (GS1-128 + DataMatrix)
  - a malformed code (`(01)12345`, plain Code 128 only)
  - a bare catalogue number (plain Code 128 only)
  - one used-up trunk row (quantity 0), if the trunk has one (GS1-128 + DataMatrix)

## Layout (changed 2026-12-13)

A4 portrait, one row per stock line. Rows are never split across pages: a row that doesn't fit starts the next page.

- **Top of the row:** two compact lines.
  - Line 1: product name, catalogue number, and GTIN and tracking on the right.
  - Line 2: lot or serial, quantity, expiry, and the Expired / Expires soon tag.
- **Below:** a white box with the GS1-128 across most of the width and the GS1 DataMatrix on the right.
  - The box covers both symbols, their quiet zones (at least 10 modules for the GS1-128, 2 modules for the DataMatrix), the human-readable text and the "2D" caption.
  - On expired rows the box stays white and the rest of the row is pink.

| Symbol | Size |
| --- | --- |
| GS1-128 | X = 1.37 pt (0.48 mm) for the longest code, `…(21)SNCOIL0001`, 299 modules. Up to 1.533 pt (0.54 mm) for the 266-module codes. Bars 55 pt (19.4 mm). Each code is as wide as the slot allows, capped at 1.6 pt. The script stops if any GS1-128 would fall below 1.3 pt. |
| GS1 DataMatrix | 20 × 20 modules at 2.2 pt (0.78 mm) per module, so the symbol is 15.5 mm. 2-module quiet zone. Centred on the bars. |

The test page uses the same box. The two plain Code 128 tests have no DataMatrix and use X = 1.6 pt.

**Why.**

- **Before:** every GS1-128 was squeezed into a 300 pt slot, so X ≈ 0.94–1.05 pt, with 40 pt bars. The pink expired shading ran behind the bars and the quiet zones.
- **Phone reports (2026-12-13, camera at 2x zoom):**
  - `…(10)LMC2402` and `…(10)LASP2401` scanned at once.
  - `…(21)SNCOIL0001` (299 modules, the longest) and the expired `…(10)LGS2311` (pink row) needed effort.
- **The larger X and the white box help at the same camera distance.** If you fill the frame with the code instead, a GS1-128 still has the same number of modules, so pixels per module don't change.
- **The DataMatrix is the real gain.** It has 20 modules across instead of about 300, plus Reed-Solomon error correction, which also stops the substitution misreads seen on 2026-12-12 (see below).

## Barcode format

Each stock line has a GS1-128 (Code 128 with FNC1, the symbology of a typical rep stock sheet) and a GS1 DataMatrix (ECC 200 with FNC1 first, the usual UDI symbol on device labels). Both hold the same element string:

FNC1 in the first position, then `(01)` GTIN-14 = `Product2.demo_p_GTIN__c`, then `(17)` expiry YYMMDD, then exactly one variable-length AI as the last element: `(10)` lot, or `(21)` serial for serialized products. Because the only variable-length field is last, no FNC1 separator is needed in either symbol. That matters because the phone app does not send one (see below).

A phone reading the DataMatrix gets the element string without parentheses and without a GS, for example `01095201230000351727100621SNCOIL0001`, possibly with `]d2` in front. `parseGs1` reads both forms.

**GTINs (changed 2026-12-12).** The products carry demo GTIN-14s with a valid GS1 mod-10 check digit, on GS1 prefix **952**, which GS1 reserves for demonstrations and examples ([GS1 Style Guide, rule "GS1 prefix 952 for examples"](https://www.gs1.org/docs/GS1-Style-Guide.pdf)). They are stored as 14 digits:

| Catalogue | Old GTIN (wrong check digit) | New GTIN-14 |
| --- | --- | --- |
| DP-ASP6F | `000000100016` (should end in 4) | `09520123000011` |
| DP-MC021 | `000000100023` (should end in 1) | `09520123000028` |
| DP-COIL3 | `000000100030` (should end in 8) | `09520123000035` |
| DP-THROMB | `000000100047` (should end in 5) | `09520123000042` |
| DP-GS8F | `000000100054` (should end in 2) | `09520123000059` |
| test "unknown product" | `00000000999998` | `09520123999995` (valid, on no product) |

**Sheets printed before 2026-12-12 no longer match any product.** Regenerate and reprint.

This is what `lwc/demo_p_scanLib` reads:

- **`parseGs1`** accepts:
  - the raw form, with FNC1 dropped or sent as GS (ASCII 29);
  - a symbology identifier in front (`]C1`, `]d2`, `]Q3`, `]e0`);
  - the bracketed text form.
- `(00)`, `(01)`, `(02)`, `(11)`–`(17)` and `(20)` are fixed length. `(10)`, `(21)` and other variable-length AIs end at GS or at the end of the text. Parsing stops at an AI it can't skip, keeping what it already read.
- **`gtin14`** compares any GTIN-8/12/13/14 as 14 digits, left-padded with zeros, which keeps the check digit valid. The old "14 → 12" rule dropped two digits even when they weren't zeros.
- **`resolveScan`** needs a correct check digit, and also takes a bare GTIN (EAN-13 / UPC-A / ITF-14 carry only the digits).

**What the phone returns.** On 2026-12-12 Tara's phone returned GS1-128 scans with a literal `]C1` prefix and no GS character; the raw text was kept on the unknown lines of ESS 00001658. Some of those reads were corrupted: for example `…1727012410LMC2402` came back as `…1427011710LMD2402`.

- **The wrong check digits were not the cause, and the new GTINs don't make phone reads more reliable.** The likely cause was density: 266–299 modules in a 300 pt slot, X ≈ 1 pt (0.35 mm). Since 2026-12-13 the codes are wider (see Layout) and every line also has a DataMatrix.
- **zxing on the rendered PDF (2026-12-13, before vs after the new layout).**
  - Method: each page rendered once at 432 dpi with pdf.js, then downsampled to 72–144 dpi. Each dpi has 4 trials: 2 sub-pixel offsets × no blur / 0.8 px blur. Each image is decoded with zxing-wasm. The settings are the same for both sheets.
  - Equal dpi stands for equal camera distance. This is a synthetic render, not a phone camera: no perspective, glare, focus or motion.

  | dpi | `SNCOIL0001` before (1D) | after 1D | after 2D | `LGS2311` before (1D) | after 1D | after 2D | All 1D read, before → after | All 2D read |
  | --- | --- | --- | --- | --- | --- | --- | --- | --- |
  | 90 | 0/4 | 0/4 | 2/4 | 0/4 | 3/4 | 2/4 | 7/112 → 59/112 | 62/104 |
  | 108 | 0/4 | 3/4 | 4/4 | 0/4 | 4/4 | 4/4 | 12/112 → 103/112 | 104/104 |
  | 126 | 1/4 | 4/4 | 4/4 | 2/4 | 4/4 | 4/4 | 46/112 → 111/112 | 104/104 |
  | 144 | 1/4 | 4/4 | 4/4 | 4/4 | 4/4 | 4/4 | 74/112 → 112/112 | 104/104 |

  - Decoded at 288 dpi, every GS1-128 and every DataMatrix reads back exactly:
    - all 28 linear codes: 26 GS1-128 with `]C1`, plus the 2 plain Code 128 tests;
    - all 26 GS1 DataMatrix, with `]d2` and no GS, not mirrored;
    - `parseGs1` gives the same GTIN, expiry, lot and serial as the printed text.
- **Scan one code per line.** The ESS / Audit camera runs with multi-scan on (`demo_p_scanLib.scanWithCamera`). If one session captures both codes of a line:
  - a lot is added twice, with a "Same lot again" warning;
  - a serial gives "Already on this ESS".
  Aim at the DataMatrix, or at the GS1-128 alone. Still to check on the phone: whether multi-scan captures both codes of a row at 2x zoom.
- **Scan from paper** printed at 100 % (no "fit to page"), or off a screen at a zoom where the codes are at least printed size.

**Checks before the PDF is written.** The script:

1. checks every product GTIN's check digit;
2. encodes every symbol (GS1-128, GS1 DataMatrix, plain Code 128) with bwip-js **GS1 lint on** (no `dontlint`), which checks AI syntax, the `(01)` check digit and the `(17)` date;
3. loads the real `demo_p_scanLib.js` and runs every payload through `resolveScan` and `matchStock`. Each line must resolve to its own product and its own stock row.
   - GS1-128 forms: plain, `]C1`-prefixed, bracketed, leading GS.
   - DataMatrix forms: plain element string, `]d2`-prefixed.
4. checks the layout: every GS1-128 gets X ≥ 1.3 pt, and the DataMatrix fits the barcode band.

If anything fails, the script stops and writes nothing. The 2026-12-13 run printed:

`Encoded 54 symbols (28 linear, 26 DataMatrix) … validated 158 scans against demo_p_scanLib.js (106 linear forms, 52 DataMatrix forms)`.

## Expected results when scanning (ESS > Add Products, as the rep; updated 2026-12-13, see `Docs/demo_p_Build/04_ESS.md` §4.8, §4.9, §4.16)

| Scan | Result |
| --- | --- |
| Trunk line, not expired | Line shown at once (saved in the background), labelled **From <rep name>** (In TS Inventory), Replenish = true. Nothing is taken from the trunk and no stock row is linked (since 2026-12-13, `Docs/demo_p_Build/04_ESS.md` §4.16). Expiry comes from the barcode. |
| GS1-128 or DataMatrix of the same line | Same result: both carry the same element string. |
| Same serial twice | "Already on this ESS" error. A lot scanned twice gives a "Same lot again" warning and adds another unit. This includes the two codes of one line captured in the same multi-scan. |
| Trunk line, expired | Added like any other line. Today the ESS has **no** expiry warning. The Audit tally marks it "(expired)". |
| Hospital consignment line | Added with the label "Not in TS Inventory", not replenished. In an Audit of that consignment location it matches the expected stock. |
| Unknown GTIN / malformed | Not found: an "Unknown product (unmatched barcode)" line holding the barcode text. It is not listed on the Replenishment tab. In an Audit it is counted as an unknown row. |
| Catalogue number only | The Add box opens and asks for that product's lot or serial number; Enter adds the line. |
| Used-up trunk row (qty 0) | Since 2026-12-13: In TS Inventory (the lot / serial is in the trunk, any quantity counts), labelled **From <rep name>**. In an Audit of the trunk it is not expected stock (quantity 0), so it counts as extra. The generator checks both. |
