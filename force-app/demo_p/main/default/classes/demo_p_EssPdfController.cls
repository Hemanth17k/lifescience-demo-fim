/**
 * demo_p lightweight FIM demo, Stage 4 §4.10: controller of the customer-facing ESS PDF ("ESS Summary Report",
 * page demo_p_EssPdf, renderAs pdf). Rendered by demo_p_EssPdfJob as the user who submitted (the rep, also after an offline sync).
 * with sharing: the page is URL-addressable (/apex/demo_p_EssPdf?id=<visit>), so it only shows visits the viewer can read;
 * user and trunk-location names come through a small without-sharing lookup (names only).
 * Customer content only: account + billing address, date (visit date), one row per line (product code, TS owner,
 * description, lot / serial, reason, qty, unit price), total, facility signature, representatives.
 * Removed after the user's review (2026-12-13): Sold-To block, TS Location column.
 * Not shown: order number, notes, form type, replenish / approval, Not-in-TS flags, raw barcode text, status.
 * Unknown-product lines (unmatched barcodes): "Unknown Product", no product code or lot, "Billing will price the line",
 * left out of the total (with a note under it).
 * Signature image: the PDF engine does not render data: URIs (any size shows a 48x48 broken-image icon), so the page links
 * the PNG file that demo_p_EssPdfJob.saveSignatures put on the visit in the submit transaction (download URL).
 * Once the PDF is saved, demo_p_EssPdfJob deletes that file and clears demo_p_Signature__c (2026-12-13); name, title and
 * date stay, so a later render still shows "signed by" (without the image), never "Not signed".
 */
public with sharing class demo_p_EssPdfController {
    public static final String PNG_PREFIX = 'data:image/png;base64,';
    public static final String COMPANY_NAME = 'Demo'; // neutral demo branding: no logo, no address
    public static final String UNKNOWN_NAME = 'Unknown Product';
    public static final String BILLING_PRICES = 'Billing will price the line';
    static final String SIG_URL = '/sfc/servlet.shepherd/version/download/';
    static final Integer SIG_MAX_W = 220, SIG_MAX_H = 70; // points on the page

    public class Row {
        public String productCode { get; set; }
        public String tsOwner { get; set; }
        public String description { get; set; }
        public String lotOrSerial { get; set; }
        public String reason { get; set; }
        public Integer qty { get; set; }
        public String unitPrice { get; set; }
    }

    public String company { get { return COMPANY_NAME; } }
    public Boolean found { get; private set; }
    public String essNumber { get; private set; }
    public String accountName { get; private set; }
    public List<String> addressLines { get; private set; }
    public String procedureDate { get; private set; }
    public List<Row> rows { get; private set; }
    public String goodsTotal { get; private set; }
    public Boolean excludesBilling { get; private set; }
    public String primaryOwner { get; private set; }
    public String coOwners { get; private set; }
    public Boolean signed { get; private set; }
    public String signerName { get; private set; }
    public String signerTitle { get; private set; }
    public String signedOn { get; private set; }
    public String signatureSrc { get; private set; }
    public Integer signatureWidth { get; private set; }
    public Integer signatureHeight { get; private set; }

    public demo_p_EssPdfController() {
        found = false;
        signed = false;
        excludesBilling = false;
        rows = new List<Row>();
        addressLines = new List<String>();
        String raw = ApexPages.currentPage().getParameters().get('id');
        Id visitId;
        try { visitId = Id.valueOf(raw); } catch (Exception e) { return; }
        load(visitId);
    }

    void load(Id visitId) {
        List<Visit> vs = [SELECT Id, Name, OwnerId, demo_p_Visit_Date__c, demo_p_Order__c, RecordTypeId,
                                 Account.Name, Account.BillingStreet,
                                 Account.BillingCity, Account.BillingState, Account.BillingPostalCode, Account.BillingCountry,
                                 demo_p_Signature__c, demo_p_Signed_By__c, demo_p_Signer_Title__c, demo_p_Signed_On__c, demo_p_Submitted_On__c
                          FROM Visit WHERE Id = :visitId];
        if (vs.isEmpty() || !demo_p_Config.isEssVisit(vs[0])) return;
        Visit v = vs[0];
        found = true;
        essNumber = v.Name;
        procedureDate = iso(v.demo_p_Visit_Date__c);
        if (v.Account != null) {
            accountName = v.Account.Name;
            addressLines = address(v.Account);
        }

        List<Id> coOwnerIds = new List<Id>();
        for (demo_p_ESS_Co_Owner__c c : [SELECT demo_p_User__c FROM demo_p_ESS_Co_Owner__c WHERE demo_p_Visit__c = :visitId AND demo_p_User__c != null]) {
            coOwnerIds.add(c.demo_p_User__c);
        }
        List<OrderItem> lines = v.demo_p_Order__c == null ? new List<OrderItem>()
            : [SELECT Product2.Name, Product2.demo_p_Catalog_Number__c, Quantity, UnitPrice, demo_p_Lot_Number__c, demo_p_Serial_Number__c,
                      demo_p_Reason__c, demo_p_Stock_Owner__c
               FROM OrderItem WHERE OrderId = :v.demo_p_Order__c ORDER BY Product2.Name, CreatedDate, Id];
        Set<Id> userIds = new Set<Id>(coOwnerIds);
        userIds.add(v.OwnerId);
        for (OrderItem l : lines) {
            if (l.demo_p_Stock_Owner__c != null) userIds.add(l.demo_p_Stock_Owner__c);
        }
        Lookups names = new Lookups();
        Map<Id, String> userName = names.users(userIds);
        primaryOwner = userName.get(v.OwnerId);
        List<String> co = new List<String>();
        for (Id u : coOwnerIds) if (userName.containsKey(u)) co.add(userName.get(u));
        co.sort();
        coOwners = co.isEmpty() ? 'None' : String.join(co, ', ');

        Decimal total = 0;
        List<Row> unknownRows = new List<Row>();
        for (OrderItem l : lines) {
            Boolean unknown = l.Product2.demo_p_Catalog_Number__c == demo_p_EssService.UNKNOWN_CATALOG;
            Decimal qty = l.Quantity == null ? 1 : l.Quantity;
            Row r = new Row();
            r.qty = qty.intValue();
            r.reason = l.demo_p_Reason__c;
            r.tsOwner = userName.get(l.demo_p_Stock_Owner__c != null ? l.demo_p_Stock_Owner__c : v.OwnerId);
            if (unknown) {
                // what was scanned (the raw barcode in the lot field) is internal: Billing works from the ESS record
                r.productCode = '';
                r.description = UNKNOWN_NAME;
                r.lotOrSerial = '';
                r.unitPrice = BILLING_PRICES;
                excludesBilling = true;
                unknownRows.add(r);
                continue;
            }
            r.productCode = l.Product2.demo_p_Catalog_Number__c;
            r.description = l.Product2.Name;
            r.lotOrSerial = String.isNotBlank(l.demo_p_Serial_Number__c) ? l.demo_p_Serial_Number__c : l.demo_p_Lot_Number__c;
            Boolean noCharge = demo_p_EssService.isNoCharge(l.demo_p_Reason__c);
            r.unitPrice = noCharge ? 'No charge' : money(l.UnitPrice);
            if (!noCharge && l.UnitPrice != null) total += l.UnitPrice * qty;
            rows.add(r);
        }
        rows.addAll(unknownRows); // known products first, in product-name order
        goodsTotal = money(total);

        // facility signature: the Submit tab saves name, title, date and the PNG (a data URL) together. Signed = a signer name:
        // the PNG is cleared once the PDF is saved (demo_p_EssPdfJob), and a later render shows the signer without the image.
        // The image comes from the signature file of this submission (no <img> when there's none: never a broken icon).
        if (String.isNotBlank(v.demo_p_Signed_By__c)) {
            signed = true;
            signerName = v.demo_p_Signed_By__c;
            signerTitle = String.isBlank(v.demo_p_Signer_Title__c) ? '-' : v.demo_p_Signer_Title__c;
            signedOn = v.demo_p_Signed_On__c == null ? '-' : v.demo_p_Signed_On__c.format('yyyy-MM-dd, h:mm a z');
        }
        if (signed && String.isNotBlank(v.demo_p_Signature__c) && v.demo_p_Signature__c.startsWith(PNG_PREFIX)) {
            Id versionId = signatureVersionId(v.Id, v.demo_p_Submitted_On__c);
            signatureSrc = versionId == null ? null : SIG_URL + versionId;
            List<Integer> wh = pngSize(v.demo_p_Signature__c.substring(PNG_PREFIX.length()));
            Decimal scale = Math.min(1.0, Math.min((Decimal) SIG_MAX_W / wh[0], (Decimal) SIG_MAX_H / wh[1]));
            signatureWidth = Math.max(1, (wh[0] * scale).intValue());
            signatureHeight = Math.max(1, (wh[1] * scale).intValue());
        }
    }

    /** Billing address as printed lines: street lines, "City, State", postal code, country (blank parts left out). */
    @TestVisible static List<String> address(Account a) {
        List<String> out = new List<String>();
        if (String.isNotBlank(a.BillingStreet)) {
            for (String s : a.BillingStreet.split('\n')) if (String.isNotBlank(s)) out.add(s.trim());
        }
        List<String> cityState = new List<String>();
        if (String.isNotBlank(a.BillingCity)) cityState.add(a.BillingCity.trim());
        if (String.isNotBlank(a.BillingState)) cityState.add(a.BillingState.trim());
        if (!cityState.isEmpty()) out.add(String.join(cityState, ', '));
        if (String.isNotBlank(a.BillingPostalCode)) out.add(a.BillingPostalCode.trim());
        if (String.isNotBlank(a.BillingCountry)) out.add(a.BillingCountry.trim());
        return out;
    }

    /** Latest version of the newest signature PNG on the visit created for the current submission (at or after Submitted On). */
    @TestVisible static Id signatureVersionId(Id visitId, Datetime submittedOn) {
        Datetime from0 = demo_p_EssPdfJob.since(submittedOn);
        for (ContentDocumentLink l : [SELECT ContentDocument.Title, ContentDocument.FileExtension, ContentDocument.CreatedDate,
                                             ContentDocument.LatestPublishedVersionId
                                      FROM ContentDocumentLink WHERE LinkedEntityId = :visitId ORDER BY ContentDocument.CreatedDate DESC]) {
            if (l.ContentDocument.Title != null && l.ContentDocument.Title.startsWith(demo_p_EssPdfJob.SIG_TITLE_PREFIX)
                && l.ContentDocument.FileExtension == 'png' && (from0 == null || l.ContentDocument.CreatedDate >= from0)) {
                return l.ContentDocument.LatestPublishedVersionId;
            }
        }
        return null;
    }

    /**
     * Names only, without sharing: the visit and its lines were read with sharing above. User names through Visit.Owner
     * came back empty for test-created users; names are not confidential here.
     */
    without sharing class Lookups {
        Map<Id, String> users(Set<Id> ids) {
            Map<Id, String> out = new Map<Id, String>();
            for (User u : [SELECT Id, Name FROM User WHERE Id IN :ids]) out.put(u.Id, u.Name);
            return out;
        }
    }

    /** Width and height from the PNG IHDR chunk (bytes 16-23); a default box when it can't be read. */
    @TestVisible static List<Integer> pngSize(String base64) {
        try {
            String hex = EncodingUtil.convertToHex(EncodingUtil.base64Decode(base64.left(64)));
            Integer w = Integer.valueOf(hexToLong(hex.substring(32, 40))), h = Integer.valueOf(hexToLong(hex.substring(40, 48)));
            if (w > 0 && h > 0) return new List<Integer>{ w, h };
        } catch (Exception e) {
            System.debug(LoggingLevel.WARN, 'demo_p signature size unreadable: ' + e.getMessage());
        }
        return new List<Integer>{ SIG_MAX_W, SIG_MAX_H };
    }
    static Long hexToLong(String hex) {
        Long n = 0;
        for (Integer i = 0; i < hex.length(); i++) n = n * 16 + '0123456789abcdef'.indexOf(hex.substring(i, i + 1).toLowerCase());
        return n;
    }

    /** 2026-12-10 (the date as stored, no time zone shift); '-' when empty. */
    public static String iso(Date d) {
        return d == null ? '-' : Datetime.newInstanceGmt(d, Time.newInstance(0, 0, 0, 0)).formatGmt('yyyy-MM-dd');
    }

    public static String day(Date d) {
        return d == null ? '-' : Datetime.newInstanceGmt(d, Time.newInstance(0, 0, 0, 0)).formatGmt('d MMM yyyy');
    }

    /** $1,234.50 (USD, the Standard Price Book currency), independent of the user's locale. */
    public static String money(Decimal amount) {
        String s = (amount == null ? 0 : amount).setScale(2).toPlainString();
        Boolean neg = s.startsWith('-');
        if (neg) s = s.substring(1);
        String whole = s.substringBefore('.'), cents = s.substringAfter('.');
        String grouped = '';
        while (whole.length() > 3) { grouped = ',' + whole.right(3) + grouped; whole = whole.left(whole.length() - 3); }
        return (neg ? '-$' : '$') + whole + grouped + '.' + cents;
    }
}
