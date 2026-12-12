/**
 * demo_p lightweight FIM demo, Stage 4 §4.10: controller of the ESS PDF (page demo_p_EssPdf, renderAs pdf).
 * Rendered by demo_p_EssPdfJob as the user who submitted (the rep, also after an offline sync).
 * with sharing: the page is URL-addressable (/apex/demo_p_EssPdf?id=<visit>), so it only shows visits the viewer can read.
 * Signature image: the PDF engine does not render data: URIs (any size shows a 48x48 broken-image icon), so the page links
 * the PNG file that demo_p_EssPdfJob.saveSignatures put on the visit in the submit transaction (download URL).
 * Lines are grouped by product like the Submit tab: lot / serial, expiry, From <trunk owner> or Not in TS Inventory, reason, price.
 */
public with sharing class demo_p_EssPdfController {
    public static final String PNG_PREFIX = 'data:image/png;base64,';
    static final String SIG_URL = '/sfc/servlet.shepherd/version/download/';
    static final Integer SIG_MAX_W = 220, SIG_MAX_H = 70; // points on the page

    public class Line {
        public String ident { get; set; }
        public String expiry { get; set; }
        public String source { get; set; }
        public Boolean notInTs { get; set; }
        public String reason { get; set; }
        public String price { get; set; }
    }
    public class ProductGroup {
        public String name { get; set; }
        public String catalogNumber { get; set; }
        public Integer qty { get; set; }
        public List<Line> lines { get; set; }
    }

    public Boolean found { get; private set; }
    public String essNumber { get; private set; }
    public String hospital { get; private set; }
    public String visitDate { get; private set; }
    public String rep { get; private set; }
    public String coOwners { get; private set; }
    public String orderNumber { get; private set; }
    public List<ProductGroup> groups { get; private set; }
    public String totalCharge { get; private set; }
    public Boolean signed { get; private set; }
    public String signatureSrc { get; private set; }
    public Integer signatureWidth { get; private set; }
    public Integer signatureHeight { get; private set; }
    public String signedLine { get; private set; }

    public demo_p_EssPdfController() {
        found = false;
        signed = false;
        groups = new List<ProductGroup>();
        String raw = ApexPages.currentPage().getParameters().get('id');
        Id visitId;
        try { visitId = Id.valueOf(raw); } catch (Exception e) { return; }
        load(visitId);
    }

    void load(Id visitId) {
        List<Visit> vs = [SELECT Id, Name, OwnerId, Account.Name, demo_p_Visit_Date__c, demo_p_Order__c, demo_p_Order__r.OrderNumber,
                                 demo_p_Signature__c, demo_p_Signed_By__c, demo_p_Signer_Title__c, demo_p_Signed_On__c, demo_p_Submitted_On__c, RecordTypeId
                          FROM Visit WHERE Id = :visitId];
        if (vs.isEmpty() || !demo_p_Config.isEssVisit(vs[0])) return;
        Visit v = vs[0];
        found = true;
        essNumber = v.Name;
        hospital = v.Account.Name;
        visitDate = day(v.demo_p_Visit_Date__c);
        orderNumber = v.demo_p_Order__r == null ? '-' : v.demo_p_Order__r.OrderNumber;
        List<Id> coOwnerIds = new List<Id>();
        for (demo_p_ESS_Co_Owner__c c : [SELECT demo_p_User__c FROM demo_p_ESS_Co_Owner__c WHERE demo_p_Visit__c = :visitId AND demo_p_User__c != null]) {
            coOwnerIds.add(c.demo_p_User__c);
        }
        List<OrderItem> lines = v.demo_p_Order__c == null ? new List<OrderItem>()
            : [SELECT Product2Id, Product2.Name, Product2.demo_p_Catalog_Number__c, Quantity, UnitPrice, demo_p_Lot_Number__c,
                      demo_p_Serial_Number__c, demo_p_Expiration_Date__c, demo_p_Reason__c, demo_p_Not_In_Stock__c, demo_p_Stock_Owner__c
               FROM OrderItem WHERE OrderId = :v.demo_p_Order__c ORDER BY Product2.Name, CreatedDate, Id];
        Set<Id> userIds = new Set<Id>(coOwnerIds);
        userIds.add(v.OwnerId);
        for (OrderItem l : lines) if (l.demo_p_Stock_Owner__c != null) userIds.add(l.demo_p_Stock_Owner__c);
        Map<Id, String> userName = new UserNames().byId(userIds);
        rep = userName.get(v.OwnerId);
        List<String> names = new List<String>();
        for (Id u : coOwnerIds) if (userName.containsKey(u)) names.add(userName.get(u));
        names.sort();
        coOwners = names.isEmpty() ? 'None' : String.join(names, ', ');

        Decimal total = 0;
        Map<Id, ProductGroup> byProduct = new Map<Id, ProductGroup>();
        for (OrderItem l : lines) {
            ProductGroup g = byProduct.get(l.Product2Id);
            if (g == null) {
                g = new ProductGroup();
                g.name = l.Product2.Name; g.catalogNumber = l.Product2.demo_p_Catalog_Number__c; g.qty = 0; g.lines = new List<Line>();
                byProduct.put(l.Product2Id, g);
                groups.add(g); // in the query's product-name order
            }
            Decimal qty = l.Quantity == null ? 1 : l.Quantity;
            g.qty += qty.intValue();
            Line x = new Line();
            x.ident = String.isNotBlank(l.demo_p_Serial_Number__c) ? 'SN ' + l.demo_p_Serial_Number__c
                : 'Lot ' + (String.isBlank(l.demo_p_Lot_Number__c) ? '-' : l.demo_p_Lot_Number__c);
            x.expiry = l.demo_p_Expiration_Date__c == null ? '' : 'Exp ' + day(l.demo_p_Expiration_Date__c);
            x.notInTs = l.demo_p_Not_In_Stock__c == true;
            String owner = userName.get(l.demo_p_Stock_Owner__c != null ? l.demo_p_Stock_Owner__c : v.OwnerId);
            x.source = x.notInTs ? 'Not in TS Inventory' : 'From ' + owner;
            x.reason = l.demo_p_Reason__c;
            Boolean noCharge = demo_p_EssService.isNoCharge(l.demo_p_Reason__c);
            Decimal amount = noCharge || l.UnitPrice == null ? 0 : l.UnitPrice * qty;
            x.price = noCharge ? 'No charge' : money(amount);
            total += amount;
            g.lines.add(x);
        }
        totalCharge = money(total);

        // signature: only all three parts together (the Submit tab enforces it); the field holds a PNG data URL,
        // the image comes from the signature file of this submission (no <img> when there's none: never a broken icon)
        if (String.isNotBlank(v.demo_p_Signed_By__c) && String.isNotBlank(v.demo_p_Signature__c) && v.demo_p_Signature__c.startsWith(PNG_PREFIX)) {
            signed = true;
            Id versionId = signatureVersionId(v.Id, v.demo_p_Submitted_On__c);
            signatureSrc = versionId == null ? null : SIG_URL + versionId;
            List<Integer> wh = pngSize(v.demo_p_Signature__c.substring(PNG_PREFIX.length()));
            Decimal scale = Math.min(1.0, Math.min((Decimal) SIG_MAX_W / wh[0], (Decimal) SIG_MAX_H / wh[1]));
            signatureWidth = Math.max(1, (wh[0] * scale).intValue());
            signatureHeight = Math.max(1, (wh[1] * scale).intValue());
            List<String> parts = new List<String>{ 'Signed by ' + v.demo_p_Signed_By__c };
            if (String.isNotBlank(v.demo_p_Signer_Title__c)) parts.add(v.demo_p_Signer_Title__c);
            if (v.demo_p_Signed_On__c != null) parts.add(v.demo_p_Signed_On__c.format('d MMM yyyy, h:mm a z'));
            signedLine = String.join(parts, ', ');
        }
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
     * User names only, without sharing: the visit and its lines were read with sharing above. A user-name lookup through
     * Visit.Owner / lookups can come back empty under sharing (seen for test-created users), and names are not confidential here.
     */
    without sharing class UserNames {
        Map<Id, String> byId(Set<Id> ids) {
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
