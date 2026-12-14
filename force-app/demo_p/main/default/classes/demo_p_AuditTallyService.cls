/**
 * demo_p lightweight FIM demo, Stage 6: audit tally (D16, D28). Without sharing: reads all stock at the audited Location.
 *  onSubmit: snapshot Expected (stock with quantity > 0 at submit) and create one Tally row per item key, then run.
 *  run:      Scanned, Accounted (ESS use between first scan and submit), Is Expired; status Completed / Discrepancy; bell.
 * Item key = product + serial, or product + lot. Unknown barcodes (no product) get a row per barcode text.
 * An audit never changes stock (D27).
 */
public without sharing class demo_p_AuditTallyService {
    public static String keyOf(Id productId, String lot, String serial) {
        if (productId == null) return 'UNKNOWN|' + norm(lot);
        if (String.isNotBlank(serial)) return productId + '|S|' + norm(serial);
        return productId + '|L|' + norm(lot);
    }
    static String norm(String s) { return s == null ? '' : s.trim().toUpperCase(); }

    public static void onSubmit(Set<Id> visitIds) {
        Map<Id, Visit> visits = new Map<Id, Visit>([SELECT Id, PlaceId, OwnerId FROM Visit WHERE Id IN :visitIds]);
        // a resubmit (office reopened the audit) starts from a fresh snapshot
        demo_p_AuditLock.deleteWithBypass([SELECT Id FROM demo_p_Scan_Line__c WHERE demo_p_Visit__c IN :visitIds AND demo_p_Row_Type__c = 'Tally']);

        Set<Id> places = new Set<Id>();
        for (Visit v : visits.values()) if (v.PlaceId != null) places.add(v.PlaceId);
        Map<Id, Map<String, demo_p_Scan_Line__c>> byPlace = new Map<Id, Map<String, demo_p_Scan_Line__c>>();
        for (demo_p_Non_Serialized_Product__c s : [SELECT Id, demo_p_Location__c, demo_p_Product__c, demo_p_Lot_Number__c, demo_p_Serial_Number__c,
                                                   demo_p_Expiration_Date__c, demo_p_Quantity__c FROM demo_p_Non_Serialized_Product__c
                                                   WHERE demo_p_Location__c IN :places AND demo_p_Quantity__c > 0 ORDER BY CreatedDate]) {
            if (!byPlace.containsKey(s.demo_p_Location__c)) byPlace.put(s.demo_p_Location__c, new Map<String, demo_p_Scan_Line__c>());
            Map<String, demo_p_Scan_Line__c> m = byPlace.get(s.demo_p_Location__c);
            String k = keyOf(s.demo_p_Product__c, s.demo_p_Lot_Number__c, s.demo_p_Serial_Number__c);
            demo_p_Scan_Line__c t = m.get(k);
            if (t == null) {
                t = tally(s.demo_p_Product__c, s.demo_p_Lot_Number__c, s.demo_p_Serial_Number__c, s.demo_p_Expiration_Date__c);
                t.demo_p_Stock__c = s.Id;
                t.demo_p_Expected__c = 0;
                m.put(k, t);
            }
            t.demo_p_Expected__c += s.demo_p_Quantity__c;
        }

        Map<Id, List<demo_p_Scan_Line__c>> scans = scansByVisit(visitIds);
        List<demo_p_Scan_Line__c> inserts = new List<demo_p_Scan_Line__c>();
        for (Visit v : visits.values()) {
            Map<String, demo_p_Scan_Line__c> rows = new Map<String, demo_p_Scan_Line__c>();
            Map<String, demo_p_Scan_Line__c> expected = byPlace.containsKey(v.PlaceId) ? byPlace.get(v.PlaceId) : new Map<String, demo_p_Scan_Line__c>();
            for (String k : expected.keySet()) rows.put(k, expected.get(k).clone(false, true));
            for (demo_p_Scan_Line__c s : scans.containsKey(v.Id) ? scans.get(v.Id) : new List<demo_p_Scan_Line__c>()) {
                String k = keyOf(s.demo_p_Product__c, s.demo_p_Lot_Number__c, s.demo_p_Serial_Number__c);
                if (rows.containsKey(k)) continue;
                demo_p_Scan_Line__c t = tally(s.demo_p_Product__c, s.demo_p_Lot_Number__c, s.demo_p_Serial_Number__c, s.demo_p_Expiration_Date__c);
                t.demo_p_Expected__c = 0;
                rows.put(k, t);
            }
            for (demo_p_Scan_Line__c t : rows.values()) {
                t.demo_p_Visit__c = v.Id;
                t.OwnerId = v.OwnerId;
                inserts.add(t);
            }
        }
        demo_p_AuditLock.withBypass(inserts, true);
        run(visitIds);
    }

    static demo_p_Scan_Line__c tally(Id productId, String lot, String serial, Date expiry) {
        return new demo_p_Scan_Line__c(demo_p_Row_Type__c = 'Tally', demo_p_Product__c = productId, demo_p_Lot_Number__c = lot,
            demo_p_Serial_Number__c = serial, demo_p_Expiration_Date__c = expiry, demo_p_Quantity__c = null,
            demo_p_Scanned__c = 0, demo_p_Accounted__c = 0, demo_p_Recon__c = 0);
    }

    static Map<Id, List<demo_p_Scan_Line__c>> scansByVisit(Set<Id> visitIds) {
        Map<Id, List<demo_p_Scan_Line__c>> out = new Map<Id, List<demo_p_Scan_Line__c>>();
        for (demo_p_Scan_Line__c s : [SELECT Id, demo_p_Visit__c, demo_p_Product__c, demo_p_Lot_Number__c, demo_p_Serial_Number__c,
                                      demo_p_Expiration_Date__c, demo_p_Quantity__c FROM demo_p_Scan_Line__c
                                      WHERE demo_p_Visit__c IN :visitIds AND demo_p_Row_Type__c = 'Scan' ORDER BY CreatedDate]) {
            if (!out.containsKey(s.demo_p_Visit__c)) out.put(s.demo_p_Visit__c, new List<demo_p_Scan_Line__c>());
            out.get(s.demo_p_Visit__c).add(s);
        }
        return out;
    }

    /** Recalculates the tally and sets Completed / Discrepancy. Expected is never recalculated (snapshot). */
    public static void run(Set<Id> visitIds) {
        Map<Id, Visit> visits = new Map<Id, Visit>([SELECT Id, Name, PlaceId, Place.Name, OwnerId, demo_p_Audit_Status__c, demo_p_First_Scan_On__c,
                                                    demo_p_Submitted_On__c FROM Visit WHERE Id IN :visitIds]);
        Map<Id, List<demo_p_Scan_Line__c>> scans = scansByVisit(visitIds);

        // ESS use (D28): ESS lines taken from a stock row at the audited Location (any quantity: used-up rows count too)
        Set<Id> places = new Set<Id>();
        for (Visit v : visits.values()) if (v.PlaceId != null) places.add(v.PlaceId);
        Map<Id, String> keyByStock = new Map<Id, String>();
        Map<Id, Id> placeByStock = new Map<Id, Id>();
        for (demo_p_Non_Serialized_Product__c s : [SELECT Id, demo_p_Location__c, demo_p_Product__c, demo_p_Lot_Number__c, demo_p_Serial_Number__c
                                                   FROM demo_p_Non_Serialized_Product__c WHERE demo_p_Location__c IN :places]) {
            keyByStock.put(s.Id, keyOf(s.demo_p_Product__c, s.demo_p_Lot_Number__c, s.demo_p_Serial_Number__c));
            placeByStock.put(s.Id, s.demo_p_Location__c);
        }
        List<OrderItem> used = keyByStock.isEmpty() ? new List<OrderItem>() :
            [SELECT Id, Quantity, demo_p_Stock__c, Order.demo_p_Visit__r.demo_p_Submitted_On__c FROM OrderItem
             WHERE demo_p_Stock__c IN :keyByStock.keySet() AND Order.demo_p_Visit__r.demo_p_Submitted_On__c != null];

        List<demo_p_Scan_Line__c> tallyUpdates = new List<demo_p_Scan_Line__c>();
        List<Visit> visitUpdates = new List<Visit>();
        for (Visit v : visits.values()) {
            Map<String, Decimal> scanned = new Map<String, Decimal>();
            for (demo_p_Scan_Line__c s : scans.containsKey(v.Id) ? scans.get(v.Id) : new List<demo_p_Scan_Line__c>()) {
                String k = keyOf(s.demo_p_Product__c, s.demo_p_Lot_Number__c, s.demo_p_Serial_Number__c);
                scanned.put(k, (scanned.containsKey(k) ? scanned.get(k) : 0) + (s.demo_p_Quantity__c == null ? 1 : s.demo_p_Quantity__c));
            }
            Map<String, Decimal> usedByKey = new Map<String, Decimal>();
            if (v.demo_p_First_Scan_On__c != null && v.demo_p_Submitted_On__c != null) {
                for (OrderItem l : used) {
                    if (placeByStock.get(l.demo_p_Stock__c) != v.PlaceId) continue;
                    Datetime at = l.Order.demo_p_Visit__r.demo_p_Submitted_On__c;
                    if (at < v.demo_p_First_Scan_On__c || at > v.demo_p_Submitted_On__c) continue;
                    String k = keyByStock.get(l.demo_p_Stock__c);
                    usedByKey.put(k, (usedByKey.containsKey(k) ? usedByKey.get(k) : 0) + (l.Quantity == null ? 1 : l.Quantity));
                }
            }
            Integer off = 0;
            for (demo_p_Scan_Line__c t : [SELECT Id, demo_p_Product__c, demo_p_Lot_Number__c, demo_p_Serial_Number__c, demo_p_Expiration_Date__c,
                                          demo_p_Expected__c, demo_p_Recon__c FROM demo_p_Scan_Line__c
                                          WHERE demo_p_Visit__c = :v.Id AND demo_p_Row_Type__c = 'Tally']) {
                String k = keyOf(t.demo_p_Product__c, t.demo_p_Lot_Number__c, t.demo_p_Serial_Number__c);
                Decimal sc = scanned.containsKey(k) ? scanned.get(k) : 0;
                Decimal ex = t.demo_p_Expected__c == null ? 0 : t.demo_p_Expected__c;
                Decimal u = usedByKey.containsKey(k) ? usedByKey.get(k) : 0;
                Decimal acc = -Math.min(u, Math.max(0, sc - ex));
                Decimal rec = t.demo_p_Recon__c == null ? 0 : t.demo_p_Recon__c;
                if (sc + acc + rec - ex != 0) off++;
                tallyUpdates.add(new demo_p_Scan_Line__c(Id = t.Id, demo_p_Scanned__c = sc, demo_p_Accounted__c = acc, demo_p_Recon__c = rec,
                    demo_p_Is_Expired__c = t.demo_p_Expiration_Date__c != null && t.demo_p_Expiration_Date__c < Date.today()));
            }
            String status = off == 0 ? 'Completed' : 'Discrepancy';
            if (status != v.demo_p_Audit_Status__c) {
                visitUpdates.add(new Visit(Id = v.Id, demo_p_Audit_Status__c = status));
                String title = 'Audit result — ' + status + (off == 0 ? '' : ' (' + off + (off == 1 ? ' item)' : ' items)'));
                demo_p_Notify.bell(new Set<Id>{ v.OwnerId }, title, (v.Place == null ? '' : v.Place.Name + ': ') + title, v.Id);
            }
        }
        demo_p_AuditLock.withBypass(tallyUpdates);
        demo_p_AuditLock.withBypass(visitUpdates);
    }
}
