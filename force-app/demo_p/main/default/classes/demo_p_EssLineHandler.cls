/**
 * demo_p lightweight FIM demo, Stage 4: OrderItem rules for ESS lines.
 * Only lines carrying demo_p_Client_Key__c (every line our screens and jobs create) are looked at,
 * so other demos' OrderItems pay no query.
 */
public without sharing class demo_p_EssLineHandler {
    static final Set<String> TRACKED = new Set<String>{ 'Quantity', 'UnitPrice', 'PricebookEntryId', 'demo_p_Reason__c', 'demo_p_Replenish__c',
        'demo_p_Lot_Number__c', 'demo_p_Serial_Number__c', 'demo_p_Expiration_Date__c', 'demo_p_Stock__c', 'demo_p_Stock_Owner__c',
        'demo_p_Approval_Status__c', 'demo_p_Approval_Comment__c', 'demo_p_Not_In_Stock__c' };

    public static void run() {
        List<OrderItem> recs = new List<OrderItem>();
        for (OrderItem l : (List<OrderItem>) (Trigger.isDelete ? Trigger.old : Trigger.new)) {
            if (String.isNotBlank(l.demo_p_Client_Key__c)) recs.add(l);
        }
        if (recs.isEmpty()) return;
        Set<Id> orderIds = new Set<Id>();
        for (OrderItem l : recs) orderIds.add(l.OrderId);
        Map<Id, Order> orders = new Map<Id, Order>([SELECT Id, demo_p_Visit__c, demo_p_Visit__r.demo_p_ESS_Status__c
                                                     FROM Order WHERE Id IN :orderIds AND demo_p_Visit__c != null]);
        List<OrderItem> ours = new List<OrderItem>();
        for (OrderItem l : recs) if (orders.containsKey(l.OrderId)) ours.add(l);
        if (ours.isEmpty()) return;

        Boolean exempt = demo_p_EssLock.exempt();
        Map<Id, OrderItem> olds = (Map<Id, OrderItem>) Trigger.oldMap;

        if (Trigger.isAfter) {
            // first line moves the ESS from New to Incomplete (also after an offline sync)
            List<Visit> start = new List<Visit>();
            Set<Id> seen = new Set<Id>();
            for (OrderItem l : ours) {
                Order o = orders.get(l.OrderId);
                if (o.demo_p_Visit__r.demo_p_ESS_Status__c == 'New' && seen.add(o.demo_p_Visit__c)) {
                    start.add(new Visit(Id = o.demo_p_Visit__c, demo_p_ESS_Status__c = 'Incomplete'));
                }
            }
            demo_p_EssLock.withBypass(start);
            return;
        }

        // lock
        if (!exempt) {
            for (OrderItem l : ours) {
                if (demo_p_EssService.OPEN.contains(orders.get(l.OrderId).demo_p_Visit__r.demo_p_ESS_Status__c)) continue;
                if (Trigger.isUpdate && !changed(l, olds.get(l.Id))) continue;
                l.addError(demo_p_EssLock.MSG);
            }
        }
        if (Trigger.isDelete) return;

        // reason default + no-charge price; going back to a charge reason restores the list price
        Set<Id> needPrice = new Set<Id>();
        for (OrderItem l : ours) {
            if (String.isBlank(l.demo_p_Reason__c)) l.demo_p_Reason__c = demo_p_EssService.DEFAULT_REASON;
            if (l.demo_p_Approval_Status__c == null) l.demo_p_Approval_Status__c = 'Not Required';
            if (demo_p_EssService.isNoCharge(l.demo_p_Reason__c)) l.UnitPrice = 0;
            else if (Trigger.isUpdate && demo_p_EssService.isNoCharge(olds.get(l.Id).demo_p_Reason__c)) needPrice.add(l.PricebookEntryId);
        }
        if (!needPrice.isEmpty()) {
            Map<Id, PricebookEntry> pbe = new Map<Id, PricebookEntry>([SELECT Id, UnitPrice FROM PricebookEntry WHERE Id IN :needPrice]);
            for (OrderItem l : ours) {
                if (needPrice.contains(l.PricebookEntryId) && !demo_p_EssService.isNoCharge(l.demo_p_Reason__c)) l.UnitPrice = pbe.get(l.PricebookEntryId).UnitPrice;
            }
        }

        // same serial twice on one ESS is blocked
        Map<String, Id> existing = new Map<String, Id>();
        for (OrderItem e : [SELECT Id, OrderId, demo_p_Serial_Number__c FROM OrderItem
                            WHERE OrderId IN :orders.keySet() AND demo_p_Serial_Number__c != null]) {
            existing.put(e.OrderId + '|' + e.demo_p_Serial_Number__c.toUpperCase(), e.Id);
        }
        Set<String> inBatch = new Set<String>();
        for (OrderItem l : ours) {
            if (String.isBlank(l.demo_p_Serial_Number__c)) continue;
            String k = l.OrderId + '|' + l.demo_p_Serial_Number__c.toUpperCase();
            Id other = existing.get(k);
            if ((other != null && other != l.Id) || !inBatch.add(k)) l.addError('Serial ' + l.demo_p_Serial_Number__c + ' is already on this ESS.');
        }
    }

    static Boolean changed(OrderItem n, OrderItem o) {
        for (String f : TRACKED) if (n.get(f) != o.get(f)) return true;
        return false;
    }
}
