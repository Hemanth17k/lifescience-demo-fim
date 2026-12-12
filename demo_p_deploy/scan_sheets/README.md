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

`(01)` GTIN-14 = `00` + the 12-digit `Product2.demo_p_GTIN__c`, then `(17)` expiry YYMMDD, then exactly one variable-length AI as the last element: `(10)` lot, or `(21)` serial for serialized products.

That is what `lwc/demo_p_scanLib` `parseGs1` reads:

- it handles the FNC1/GS form, a `]C1` prefix and the bracketed text form
- `(01)`, `(17)` and `(11)` are fixed length
- `(10)` and `(21)` end at GS or at end of text
- any other AI makes the code be treated as plain text, so the sheet never uses one

`gtinKeys` maps GTIN-14 to the 12 digits stored on Product2. The seeded demo GTINs have no valid GS1 check digit, so bwip-js runs with `dontlint`. Phone scanners don't check it.

Before writing the PDF, the script loads the real `demo_p_scanLib.js` and runs every payload through `resolveScan` and `matchStock`, in the plain, `]C1`-prefixed, bracketed and leading-GS forms. Each line must resolve to its own product and its own stock row. If any line fails, the script stops and writes nothing.

## Expected results when scanning (ESS > Add Products, as the rep; updated 2026-12-12, see `Docs/demo_p_Build/04_ESS.md` §4.8)

| Scan | Result |
| --- | --- |
| Trunk line, not expired | Line shown at once (saved in the background) and linked to the trunk stock row (`demo_p_Stock__c`, Replenish = true). Expiry comes from the barcode. |
| Same serial twice | "Already on this ESS" error. A lot scanned twice gives a "Same lot again" warning and adds another unit. |
| Trunk line, expired | Added like any other line. Today the ESS has **no** expiry warning. The Audit tally marks it "(expired)". |
| Hospital consignment line | Added with the label "Not in TS Inventory", not replenished. In an Audit of that consignment location it matches the expected stock. |
| Unknown GTIN / malformed | Not found: an "Unknown product (unmatched barcode)" line holding the barcode text. In an Audit it is counted as an unknown row. |
| Catalogue number only | The Add box opens and asks for that product's lot or serial number; Enter adds the line. |
| Used-up trunk row (qty 0) | Added with the label "Not in TS Inventory", not replenished. |
