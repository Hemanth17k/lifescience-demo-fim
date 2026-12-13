# demo_p scan sheets

A printable PDF with one barcode per stock line for one rep (trunk stock plus each hospital consignment location), plus a page of test barcodes. Use it to test the ESS and Audit scanners in the Salesforce mobile app. Print it, or scan it off a screen.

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
- **Lines.** Stock rows of `demo_p_Non_Serialized_Product__c` at those locations with quantity greater than 0 and a `demo_p_Device` product. This is the object the ESS and Audit match against. Each row links to its `ProductItem`. Expired lines (expiry before `--date`) are shaded red. Lines expiring within 90 days get an "Expires soon" tag.
- **Test barcodes:**
  - an unknown GTIN
  - a malformed code (`(01)12345`, plain Code 128)
  - a bare catalogue number
  - one used-up trunk row (quantity 0), if the trunk has one

## Barcode format

The barcodes are GS1-128 (Code 128 with FNC1), the same layout and symbology as a typical rep stock sheet. Each one holds:

FNC1 in the first position, then `(01)` GTIN-14 = `Product2.demo_p_GTIN__c`, then `(17)` expiry YYMMDD, then exactly one variable-length AI as the last element: `(10)` lot, or `(21)` serial for serialized products. Because the only variable-length field is last, no FNC1 separator is needed. That matters because the phone app does not send one (see below).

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

- **The wrong check digits were not the cause, and the new GTINs don't make phone reads more reliable.** The likely cause is density. Each GS1-128 here is 266–299 modules in a 300 pt slot, so X ≈ 1 pt (0.35 mm), the same for the old and new data.
- **zxing on the rendered PDF:** 18/18 at 216 dpi (render scale 3); 13/18 at 144 dpi (scale 2, about 2 px per module). The old sheet gave 18/18 at 144 dpi; at that edge, which symbols pass depends on the bar pattern.
- **Scan from paper** printed at 100 %, one barcode at a time, filling the scanner frame width (landscape helps).
- **Proposed, not done:** a GS1 DataMatrix per line. The same payload as a 10.6 mm GS1 DataMatrix decoded 3/3 at 108 and 144 dpi, where GS1-128 decoded 0/3 and 1/3, and its error correction stops substitution misreads.

**Checks before the PDF is written.** The script:

1. checks every product GTIN's check digit;
2. encodes every symbol with bwip-js **GS1 lint on** (no `dontlint`), which checks AI syntax, the `(01)` check digit and the `(17)` date;
3. loads the real `demo_p_scanLib.js` and runs every payload through `resolveScan` and `matchStock`, in the plain, `]C1`-prefixed, bracketed and leading-GS forms. Each line must resolve to its own product and its own stock row.

If anything fails, the script stops and writes nothing.

## Expected results when scanning (ESS > Add Products, as the rep; updated 2026-12-13, see `Docs/demo_p_Build/04_ESS.md` §4.8, §4.9, §4.16)

| Scan | Result |
| --- | --- |
| Trunk line, not expired | Line shown at once (saved in the background), labelled **From <rep name>** (In TS Inventory), Replenish = true. Nothing is taken from the trunk and no stock row is linked (since 2026-12-13, `Docs/demo_p_Build/04_ESS.md` §4.16). Expiry comes from the barcode. |
| Same serial twice | "Already on this ESS" error. A lot scanned twice gives a "Same lot again" warning and adds another unit. |
| Trunk line, expired | Added like any other line. Today the ESS has **no** expiry warning. The Audit tally marks it "(expired)". |
| Hospital consignment line | Added with the label "Not in TS Inventory", not replenished. In an Audit of that consignment location it matches the expected stock. |
| Unknown GTIN / malformed | Not found: an "Unknown product (unmatched barcode)" line holding the barcode text. It is not listed on the Replenishment tab. In an Audit it is counted as an unknown row. |
| Catalogue number only | The Add box opens and asks for that product's lot or serial number; Enter adds the line. |
| Used-up trunk row (qty 0) | Since 2026-12-13: In TS Inventory (the lot / serial is in the trunk, any quantity counts), labelled **From <rep name>**. In an Audit of the trunk it is not expected stock (quantity 0), so it counts as extra. The generator checks both. |
