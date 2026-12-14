# demo_p deploy folder (outside force-app on purpose)

`guards_mdapi/` holds the one-line guards for **other demos'** code, in Metadata API format:
`VisitTrigger`, `PopulateVisitAmount`, `fa_Location_Trigger`, `fa_ProductItem_Trigger` and flow `Demo_Order_Default_Billing_Day`.
They are kept outside `force-app` so a plain `sf project deploy start` of this project can never push them by accident.

Build the combined package (our code + guards) with `node demo_p_deploy/build_package.js <outDir>`, then deploy or dry-run it with `--metadata-dir <outDir>`.

Rules (see `Docs/demo_p_Build/00_Overview.md` §3.1 and `01_Foundation.md` §1.7, §1.9):
1. Re-retrieve those 5 components just before deploying, re-apply the guard line, and compare, in case their owners changed them.
2. They depend on `demo_p_OtherDemoGuard` and `Order.demo_p_Visit__c`, so they deploy **together with batch A** (one combined package), never alone.
3. Deploy only with the user's explicit OK. Tell the owners of those demos first.
4. To remove demo_p later, take the guards out first.
