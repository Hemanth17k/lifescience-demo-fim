/**
 * demo_p lightweight FIM demo, Stage 6 §6.8: controller of the Audit Report PDF (page demo_p_AuditPdf, renderAs pdf).
 * Rendered by demo_p_AuditPdfJob after an audit is submitted (as the rep, also after an offline sync), and again as a new
 * version of the same file when the office reconciles a Discrepancy (as the office user).
 * with sharing: the page is URL-addressable (/apex/demo_p_AuditPdf?id=<visit>), so the Visit query proves the viewer can
 * read the audit; its scan and tally rows and the owner's name are then read without sharing (as demo_p_AuditTallyController).
 * Everything comes from the audit's own rows (the submit snapshot), never from live stock, so a regenerated version only
 * differs by what the office reconciled:
 *  - Audit details: the Scan rows per item (product + serial, or product + lot), quantities summed; unknown barcodes last.
 *  - Scan vs system: the Tally rows that differ (Scanned + Accounted - Expected <> 0, or a Recon). Diff is the final
 *    demo_p_Diff__c (Scanned + Accounted + Recon - Expected); a Recon column once the office has reconciled.
 *  - Expiration: as the hub's Expiry tab (c/demo_p_auditLib.buildExpiry): the Location's stock at submit (Tally rows with
 *    Expected > 0) plus counted items with an expiry, one row per item, earliest expiry; window
 *    demo_p_Config.expiringDays(); measured from the submit date, so a regenerated version keeps the same rows.
 *  - Reconciled: Completed with a Recon on any tally row; the date is the last tally run (the office's Run).
 * Neutral branding ("Demo"); no logo or address. Fonts: Arial (Helvetica) in the PDF engine, so signs are ASCII "+" / "-".
 */
public with sharing class demo_p_AuditPdfController {
    public static final String COMPANY_NAME = 'Demo';
    public static final String UNKNOWN_NAME = 'Unknown product';
    public static final String NONE = '—';

    public class DetailRow {
        public String productCode { get; set; }
        public String product { get; set; }
        public String lotOrSerial { get; set; }
        public String expiry { get; set; }
        public Integer qty { get; set; }
        Boolean unknown = false;
        Date expiryDate;
    }
    public class DiffRow {
        public String productCode { get; set; }
        public String product { get; set; }
        public String lotOrSerial { get; set; }
        public Integer expected { get; set; }
        public Integer counted { get; set; }
        public String recon { get; set; }
        public String diff { get; set; }
        public Integer diffValue { get; set; }
        Boolean unknown = false;
    }
    public class ExpiryRow {
        public String productCode { get; set; }
        public String product { get; set; }
        public String lotOrSerial { get; set; }
        public String expiry { get; set; }
        public String status { get; set; }
        public Boolean expired { get; set; }
        Date expiryDate;
    }

    public String company { get { return COMPANY_NAME; } }
    public Boolean found { get; private set; }
    public Id visitId { get; private set; }
    public String auditNumber { get; private set; }
    public String accountName { get; private set; }
    public Boolean hasAccount { get; private set; }
    public String locationName { get; private set; }
    public String auditType { get; private set; }
    public String status { get; private set; }
    public String quarter { get; private set; }
    public String submittedOn { get; private set; }
    public String submittedDay { get; private set; }     // "Dec 13, 2026" (email)
    public String countedAt { get; private set; }        // "12/13/2026 3:19 PM" (Scan vs system intro)
    public Boolean reconciled { get; private set; }
    public String reconciledOn { get; private set; }
    public String primaryOwner { get; private set; }
    public List<DetailRow> details { get; private set; }
    public List<DiffRow> diffs { get; private set; }
    public Boolean allMatch { get { return diffs.isEmpty(); } }
    public Boolean showRecon { get; private set; }
    public Boolean showAccountedNote { get; private set; }
    public Integer missingUnits { get; private set; }
    public Integer extraUnits { get; private set; }
    public List<ExpiryRow> expiryRows { get; private set; }
    public Integer expiringDays { get; private set; }
    public Integer expiredCount { get; private set; }
    public Integer expiringCount { get; private set; }

    /** The page: /apex/demo_p_AuditPdf?id=<audit visit>. */
    public demo_p_AuditPdfController() {
        init();
        Id vId;
        try { vId = Id.valueOf(ApexPages.currentPage().getParameters().get('id')); } catch (Exception e) { return; }
        load(vId);
    }

    /** demo_p_AuditPdfJob: the same figures for the email. */
    public demo_p_AuditPdfController(Id auditId) {
        init();
        if (auditId != null) load(auditId);
    }

    void init() {
        found = false;
        reconciled = false;
        hasAccount = false;
        showRecon = false;
        showAccountedNote = false;
        missingUnits = 0;
        extraUnits = 0;
        expiredCount = 0;
        expiringCount = 0;
        expiringDays = demo_p_Config.expiringDays();
        details = new List<DetailRow>();
        diffs = new List<DiffRow>();
        expiryRows = new List<ExpiryRow>();
    }

    void load(Id auditId) {
        List<Visit> vs = [SELECT Id, Name, RecordTypeId, OwnerId, AccountId, Account.Name, Place.Name, demo_p_Audit_Type__c,
                                 demo_p_Audit_Status__c, demo_p_Submitted_On__c
                          FROM Visit WHERE Id = :auditId];
        if (vs.isEmpty() || !demo_p_Config.isAuditVisit(vs[0])) return;
        Visit v = vs[0];
        found = true;
        visitId = v.Id;
        auditNumber = v.Name;
        hasAccount = v.AccountId != null && v.Account != null && String.isNotBlank(v.Account.Name);
        accountName = hasAccount ? v.Account.Name : NONE;
        locationName = v.Place == null ? NONE : v.Place.Name;
        auditType = String.isBlank(v.demo_p_Audit_Type__c) ? NONE : v.demo_p_Audit_Type__c;
        status = v.demo_p_Audit_Status__c;
        Datetime sub = v.demo_p_Submitted_On__c;
        submittedOn = sub == null ? NONE : sub.format('MM/dd/yyyy');
        submittedDay = sub == null ? NONE : sub.format('MMM d, yyyy');
        countedAt = sub == null ? NONE : sub.format('MM/dd/yyyy h:mm a');
        quarter = sub == null ? NONE : sub.format('yyyy') + '-Q' + ((Integer.valueOf(sub.format('M')) - 1) / 3 + 1);
        Date ref = sub == null ? Date.today() : sub.date();

        Rows rows = new Rows();
        primaryOwner = rows.userName(v.OwnerId);
        List<demo_p_Scan_Line__c> scans = rows.scans(v.Id);
        List<demo_p_Scan_Line__c> tally = rows.tally(v.Id);
        buildDetails(scans);
        buildDiffs(tally);
        buildExpiry(tally, scans, ref);

        Boolean anyRecon = false;
        Datetime lastRun = null;
        for (demo_p_Scan_Line__c t : tally) {
            if (nz(t.demo_p_Recon__c) != 0) anyRecon = true;
            if (lastRun == null || t.LastModifiedDate > lastRun) lastRun = t.LastModifiedDate;
        }
        reconciled = status == 'Completed' && anyRecon;
        reconciledOn = reconciled && lastRun != null ? lastRun.format('MM/dd/yyyy') : null;
    }

    /** Counted items: Scan rows summed per item key. */
    void buildDetails(List<demo_p_Scan_Line__c> scans) {
        Map<String, DetailRow> byKey = new Map<String, DetailRow>();
        List<DetailRow> known = new List<DetailRow>(), unknown = new List<DetailRow>();
        for (demo_p_Scan_Line__c s : scans) {
            String k = demo_p_AuditTallyService.keyOf(s.demo_p_Product__c, s.demo_p_Lot_Number__c, s.demo_p_Serial_Number__c);
            DetailRow r = byKey.get(k);
            if (r == null) {
                r = new DetailRow();
                r.unknown = s.demo_p_Product__c == null;
                r.productCode = r.unknown ? '' : s.demo_p_Product__r.demo_p_Catalog_Number__c;
                r.product = r.unknown ? UNKNOWN_NAME : s.demo_p_Product__r.Name;
                r.lotOrSerial = ident(s.demo_p_Lot_Number__c, s.demo_p_Serial_Number__c);
                r.qty = 0;
                byKey.put(k, r);
                if (r.unknown) unknown.add(r); else known.add(r);
            }
            r.qty += (s.demo_p_Quantity__c == null ? 1 : s.demo_p_Quantity__c.intValue());
            r.expiryDate = earliest(r.expiryDate, s.demo_p_Expiration_Date__c);
        }
        for (DetailRow r : known) r.expiry = day(r.expiryDate);
        for (DetailRow r : unknown) r.expiry = day(r.expiryDate);
        details.addAll(known);   // Scan rows come ordered by product name, lot, serial
        details.addAll(unknown); // unmatched barcodes last
    }

    /** Tally rows that differ from the system stock (or were reconciled). */
    void buildDiffs(List<demo_p_Scan_Line__c> tally) {
        List<DiffRow> unknown = new List<DiffRow>();
        for (demo_p_Scan_Line__c t : tally) {
            Integer ex = nz(t.demo_p_Expected__c), sc = nz(t.demo_p_Scanned__c), acc = nz(t.demo_p_Accounted__c), rec = nz(t.demo_p_Recon__c);
            Integer before = sc + acc - ex, fin = before + rec;
            if (before == 0 && rec == 0) continue;
            DiffRow r = new DiffRow();
            r.unknown = t.demo_p_Product__c == null;
            r.productCode = r.unknown ? '' : t.demo_p_Product__r.demo_p_Catalog_Number__c;
            r.product = r.unknown ? UNKNOWN_NAME : t.demo_p_Product__r.Name;
            r.lotOrSerial = ident(t.demo_p_Lot_Number__c, t.demo_p_Serial_Number__c);
            r.expected = ex;
            r.counted = sc;
            r.recon = signed(rec);
            r.diffValue = fin;
            r.diff = signed(fin);
            if (rec != 0) showRecon = true;
            if (acc != 0) showAccountedNote = true;
            if (fin < 0) missingUnits -= fin;
            if (fin > 0) extraUnits += fin;
            if (r.unknown) unknown.add(r); else diffs.add(r);
        }
        diffs.addAll(unknown);
    }

    /** Expired / expiring items, as the hub's Expiry tab (stock at submit + counted items with an expiry). */
    void buildExpiry(List<demo_p_Scan_Line__c> tally, List<demo_p_Scan_Line__c> scans, Date ref) {
        Map<String, ExpiryRow> items = new Map<String, ExpiryRow>();
        for (demo_p_Scan_Line__c t : tally) {
            if (t.demo_p_Product__c == null || nz(t.demo_p_Expected__c) <= 0) continue;
            String k = demo_p_AuditTallyService.keyOf(t.demo_p_Product__c, t.demo_p_Lot_Number__c, t.demo_p_Serial_Number__c);
            ExpiryRow r = expiryRow(t);
            r.expiryDate = t.demo_p_Expiration_Date__c;
            items.put(k, r);
        }
        Map<String, ExpiryRow> countedOnly = new Map<String, ExpiryRow>();
        for (demo_p_Scan_Line__c s : scans) {
            if (s.demo_p_Product__c == null) continue; // unknown barcodes have no product and no expiry
            String k = demo_p_AuditTallyService.keyOf(s.demo_p_Product__c, s.demo_p_Lot_Number__c, s.demo_p_Serial_Number__c);
            ExpiryRow r = items.get(k);
            if (r != null) {
                if (r.expiryDate == null) r.expiryDate = s.demo_p_Expiration_Date__c;
                continue;
            }
            r = countedOnly.get(k);
            if (r == null) { r = expiryRow(s); countedOnly.put(k, r); }
            r.expiryDate = earliest(r.expiryDate, s.demo_p_Expiration_Date__c);
        }
        for (String k : countedOnly.keySet()) if (countedOnly.get(k).expiryDate != null) items.put(k, countedOnly.get(k));

        List<ExpiryRow> listed = new List<ExpiryRow>();
        for (ExpiryRow r : items.values()) {
            if (r.expiryDate == null) continue;
            r.expired = r.expiryDate < ref;
            if (!r.expired && ref.daysBetween(r.expiryDate) > expiringDays) continue;
            r.status = r.expired ? 'Expired' : 'Expires within ' + expiringDays + ' days';
            r.expiry = day(r.expiryDate);
            if (r.expired) expiredCount++; else expiringCount++;
            listed.add(r);
        }
        // earliest expiry first, then product name and lot / serial
        Map<String, ExpiryRow> sorted = new Map<String, ExpiryRow>();
        for (ExpiryRow r : listed) sorted.put(Datetime.newInstanceGmt(r.expiryDate, Time.newInstance(0, 0, 0, 0)).formatGmt('yyyyMMdd') + '|' + r.product + '|' + r.lotOrSerial + '|' + sorted.size(), r);
        List<String> keys = new List<String>(sorted.keySet());
        keys.sort();
        for (String k : keys) expiryRows.add(sorted.get(k));
    }

    static ExpiryRow expiryRow(demo_p_Scan_Line__c l) {
        ExpiryRow r = new ExpiryRow();
        r.productCode = l.demo_p_Product__r.demo_p_Catalog_Number__c;
        r.product = l.demo_p_Product__r.Name;
        r.lotOrSerial = ident(l.demo_p_Lot_Number__c, l.demo_p_Serial_Number__c);
        return r;
    }

    /** Scan and tally rows of the audit and user names, without sharing: the Visit was read with sharing above. */
    without sharing class Rows {
        List<demo_p_Scan_Line__c> scans(Id auditId) {
            return [SELECT demo_p_Product__c, demo_p_Product__r.Name, demo_p_Product__r.demo_p_Catalog_Number__c, demo_p_Lot_Number__c,
                           demo_p_Serial_Number__c, demo_p_Expiration_Date__c, demo_p_Quantity__c
                    FROM demo_p_Scan_Line__c WHERE demo_p_Visit__c = :auditId AND demo_p_Row_Type__c = 'Scan'
                    ORDER BY demo_p_Product__r.Name NULLS LAST, demo_p_Serial_Number__c, demo_p_Lot_Number__c, CreatedDate];
        }
        List<demo_p_Scan_Line__c> tally(Id auditId) {
            return [SELECT demo_p_Product__c, demo_p_Product__r.Name, demo_p_Product__r.demo_p_Catalog_Number__c, demo_p_Lot_Number__c,
                           demo_p_Serial_Number__c, demo_p_Expiration_Date__c, demo_p_Expected__c, demo_p_Scanned__c, demo_p_Accounted__c,
                           demo_p_Recon__c, LastModifiedDate
                    FROM demo_p_Scan_Line__c WHERE demo_p_Visit__c = :auditId AND demo_p_Row_Type__c = 'Tally'
                    ORDER BY demo_p_Product__r.Name NULLS LAST, demo_p_Serial_Number__c, demo_p_Lot_Number__c];
        }
        String userName(Id userId) {
            for (User u : [SELECT Name FROM User WHERE Id = :userId]) return u.Name;
            return NONE;
        }
    }

    /** Serial if there is one, else the lot (for an unknown barcode: the scanned code, kept in the lot field). */
    static String ident(String lot, String serial) {
        return String.isNotBlank(serial) ? serial.trim() : (String.isBlank(lot) ? '' : lot.trim());
    }

    static Integer nz(Decimal d) { return d == null ? 0 : d.intValue(); }

    static Date earliest(Date a, Date b) { return a == null ? b : (b == null || a <= b ? a : b); }

    /** +2 / -1 / 0 (ASCII signs: the PDF font has no minus sign). */
    @TestVisible static String signed(Integer n) { return n > 0 ? '+' + n : String.valueOf(n); }

    /** 11/05/2028, the date as stored (no time zone shift); '' when empty. */
    @TestVisible static String day(Date d) {
        return d == null ? '' : Datetime.newInstanceGmt(d, Time.newInstance(0, 0, 0, 0)).formatGmt('MM/dd/yyyy');
    }
}
