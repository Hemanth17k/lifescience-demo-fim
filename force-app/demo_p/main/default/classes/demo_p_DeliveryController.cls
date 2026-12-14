/**
 * demo_p lightweight FIM demo: the rep's My Delivery tab (Docs/demo_p_Build/10_My_Delivery.md).
 * Replenishment requests to the user's own trunk (demo TRUNK Locations they own, as demo_p_InventoryController.getTrunks),
 * also those raised when a co-owner's ESS used their stock, as cards:
 *   Submitted = Requested, In Progress = Shipped, Received = Delivered (Cancelled is not shown).
 * A card shows while its latest step date (the date of its current status) is today or one of the 2 days before, in the
 * user's time zone; newest first. The LWC adds its static demo cards after these.
 * Cacheable (the last list shows offline), with sharing (requests are owned by the trunk's rep, see demo_p_ReplenishmentService.raise).
 */
public with sharing class demo_p_DeliveryController {

    /** Today and the 2 days before. */
    public static final Integer WINDOW_DAYS = 3;

    static final Map<String, String> LABEL = new Map<String, String>{ 'Submitted' => 'Requested', 'In Progress' => 'Shipped', 'Received' => 'Delivered' };

    public class Line {
        @AuraEnabled public String productCode;
        @AuraEnabled public String productName;
        @AuraEnabled public Decimal quantity = 0;
    }

    public class Delivery implements Comparable {
        @AuraEnabled public Id id;
        @AuraEnabled public String status;      // Requested / Shipped / Delivered
        @AuraEnabled public Integer step;       // 1 / 2 / 3
        @AuraEnabled public Datetime stepAt;    // when the current status was reached
        @AuraEnabled public Date stepDate;      // that day in the user's time zone
        @AuraEnabled public String trackingNumber;
        @AuraEnabled public List<Line> lines = new List<Line>();

        /** Newest first. */
        public Integer compareTo(Object other) {
            Datetime o = ((Delivery) other).stepAt;
            return stepAt == o ? 0 : (stepAt > o ? -1 : 1);
        }
    }

    public class Result {
        @AuraEnabled public List<Delivery> deliveries = new List<Delivery>();
        @AuraEnabled public Datetime servedAt = Datetime.now();
    }

    @AuraEnabled(cacheable=true)
    public static Result getMyDeliveries() {
        Result res = new Result();
        Set<Id> trunks = new Map<Id, Schema.Location>([SELECT Id FROM Location WHERE demo_p_Is_Demo__c = true AND LocationType = 'TRUNK'
                                                        AND OwnerId = :UserInfo.getUserId()]).keySet();
        if (trunks.isEmpty()) return res;
        Date firstDay = Date.today().addDays(1 - WINDOW_DAYS);
        // Any step reached since the window opened also changed the request, so LastModifiedDate narrows the query;
        // the exact window rule is applied per card below.
        Datetime since = Datetime.newInstance(firstDay, Time.newInstance(0, 0, 0, 0)); // midnight in the user's time zone
        Set<String> statuses = LABEL.keySet();
        for (ProductRequest pr : [SELECT Id, Status, CreatedDate, LastModifiedDate, demo_p_Shipped_On__c, demo_p_Delivered_On__c, demo_p_Tracking_Number__c,
                                  (SELECT Product2Id, Product2.ProductCode, Product2.Name, QuantityRequested FROM ProductRequestLineItems ORDER BY CreatedDate, Id)
                                  FROM ProductRequest WHERE RecordType.DeveloperName = 'demo_p_Replenishment' AND DestinationLocationId IN :trunks
                                  AND Status IN :statuses AND LastModifiedDate >= :since ORDER BY CreatedDate DESC LIMIT 200]) {
            Delivery d = toDelivery(pr);
            if (d.stepDate >= firstDay) res.deliveries.add(d);
        }
        res.deliveries.sort();
        return res;
    }

    static Delivery toDelivery(ProductRequest pr) {
        Delivery d = new Delivery();
        d.id = pr.Id;
        d.status = LABEL.get(pr.Status);
        d.step = pr.Status == 'Received' ? 3 : (pr.Status == 'In Progress' ? 2 : 1);
        d.stepAt = d.step == 3 ? pr.demo_p_Delivered_On__c : (d.step == 2 ? pr.demo_p_Shipped_On__c : pr.CreatedDate);
        // Requests shipped / received before these stamps existed (release 2026-12) have none: their last change stands in.
        if (d.stepAt == null) d.stepAt = pr.LastModifiedDate;
        d.stepDate = d.stepAt.date();
        d.trackingNumber = pr.demo_p_Tracking_Number__c;
        // raise() writes one line per unit: one row per product, quantities added up, in first-line order
        Map<Id, Line> byProduct = new Map<Id, Line>();
        for (ProductRequestLineItem i : pr.ProductRequestLineItems) {
            Line l = byProduct.get(i.Product2Id);
            if (l == null) {
                l = new Line();
                l.productCode = i.Product2.ProductCode;
                l.productName = i.Product2.Name;
                byProduct.put(i.Product2Id, l);
                d.lines.add(l);
            }
            l.quantity += i.QuantityRequested == null ? 1 : i.QuantityRequested;
        }
        return d;
    }
}
