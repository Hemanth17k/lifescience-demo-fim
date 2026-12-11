/**
 * demo_p lightweight FIM demo, Stage 3: ownership and quantities for trunks and hospital stock.
 *  - TRUNK is owned by demo_p_Rep__c; CONSIGN by the hospital's owner. Both are inventory locations.
 *  - ProductItems and Non Serialized Product rows follow their Location's owner.
 *  - A ProductItem is created the first time stock of a product lands at a Location.
 *  - ProductItem.QuantityOnHand = sum of the stock rows' quantity (rows with quantity > 0).
 */
public without sharing class demo_p_InventoryService {
    public static final String TRUNK = 'TRUNK';
    public static final String CONSIGN = 'CONSIGN';

    // ---------- Location ----------
    public static void beforeLocationSave(List<Schema.Location> locs) {
        Set<Id> accountIds = new Set<Id>();
        for (Schema.Location l : locs) if (l.LocationType == CONSIGN && l.demo_p_Account__c != null) accountIds.add(l.demo_p_Account__c);
        Map<Id, Account> accounts = accountIds.isEmpty() ? new Map<Id, Account>()
            : new Map<Id, Account>([SELECT Id, OwnerId FROM Account WHERE Id IN :accountIds]);
        for (Schema.Location l : locs) {
            if (l.LocationType == TRUNK || l.LocationType == CONSIGN) l.IsInventoryLocation = true;
            if (l.LocationType == TRUNK && l.demo_p_Rep__c != null) l.OwnerId = l.demo_p_Rep__c;
            if (l.LocationType == CONSIGN && accounts.containsKey(l.demo_p_Account__c)) l.OwnerId = accounts.get(l.demo_p_Account__c).OwnerId;
        }
    }

    /** After a Location owner change, children follow. */
    public static void cascadeLocationOwner(Map<Id, Schema.Location> changed) {
        if (changed.isEmpty()) return;
        List<ProductItem> pis = [SELECT Id, LocationId FROM ProductItem WHERE LocationId IN :changed.keySet()];
        for (ProductItem pi : pis) pi.OwnerId = changed.get(pi.LocationId).OwnerId;
        List<demo_p_Non_Serialized_Product__c> rows = [SELECT Id, demo_p_Location__c FROM demo_p_Non_Serialized_Product__c WHERE demo_p_Location__c IN :changed.keySet()];
        for (demo_p_Non_Serialized_Product__c r : rows) r.OwnerId = changed.get(r.demo_p_Location__c).OwnerId;
        update pis;
        update rows;
    }

    // ---------- ProductItem ----------
    public static void beforeProductItemInsert(List<ProductItem> pis) {
        Set<Id> locIds = new Set<Id>();
        for (ProductItem pi : pis) locIds.add(pi.LocationId);
        Map<Id, Schema.Location> locs = new Map<Id, Schema.Location>([SELECT Id, OwnerId, demo_p_Is_Demo__c FROM Location WHERE Id IN :locIds]);
        for (ProductItem pi : pis) {
            Schema.Location l = locs.get(pi.LocationId);
            if (l != null && l.demo_p_Is_Demo__c) pi.OwnerId = l.OwnerId;
        }
    }

    // ---------- stock rows ----------
    public static void beforeStockSave(List<demo_p_Non_Serialized_Product__c> rows) {
        Set<Id> locIds = new Set<Id>();
        for (demo_p_Non_Serialized_Product__c r : rows) if (r.demo_p_Location__c != null) locIds.add(r.demo_p_Location__c);
        if (locIds.isEmpty()) return;
        Map<Id, Schema.Location> locs = new Map<Id, Schema.Location>([SELECT Id, OwnerId FROM Location WHERE Id IN :locIds]);
        Map<String, Id> piByKey = new Map<String, Id>();
        for (ProductItem pi : [SELECT Id, LocationId, Product2Id FROM ProductItem WHERE LocationId IN :locIds]) piByKey.put(key(pi.LocationId, pi.Product2Id), pi.Id);
        Map<String, ProductItem> toCreate = new Map<String, ProductItem>();
        for (demo_p_Non_Serialized_Product__c r : rows) {
            Schema.Location l = locs.get(r.demo_p_Location__c);
            if (l == null) continue;
            r.OwnerId = l.OwnerId;
            if (r.demo_p_Product__c == null) continue;
            String k = key(l.Id, r.demo_p_Product__c);
            if (!piByKey.containsKey(k) && !toCreate.containsKey(k)) {
                toCreate.put(k, new ProductItem(LocationId = l.Id, Product2Id = r.demo_p_Product__c, QuantityOnHand = 0, OwnerId = l.OwnerId));
            }
        }
        if (!toCreate.isEmpty()) {
            insert toCreate.values();
            for (String k : toCreate.keySet()) piByKey.put(k, toCreate.get(k).Id);
        }
        for (demo_p_Non_Serialized_Product__c r : rows) {
            if (r.demo_p_Location__c != null && r.demo_p_Product__c != null) r.demo_p_Product_Item__c = piByKey.get(key(r.demo_p_Location__c, r.demo_p_Product__c));
        }
    }

    /** Recalculate QuantityOnHand of the given ProductItems from their stock rows. */
    public static void rollUpQuantities(Set<Id> productItemIds) {
        productItemIds.remove(null);
        if (productItemIds.isEmpty()) return;
        Map<Id, Decimal> qty = new Map<Id, Decimal>();
        for (Id i : productItemIds) qty.put(i, 0);
        for (AggregateResult ar : [SELECT demo_p_Product_Item__c pi, SUM(demo_p_Quantity__c) q FROM demo_p_Non_Serialized_Product__c
                                   WHERE demo_p_Product_Item__c IN :productItemIds AND demo_p_Quantity__c > 0 GROUP BY demo_p_Product_Item__c]) {
            qty.put((Id) ar.get('pi'), (Decimal) ar.get('q'));
        }
        List<ProductItem> upd = new List<ProductItem>();
        for (ProductItem pi : [SELECT Id, QuantityOnHand FROM ProductItem WHERE Id IN :productItemIds]) {
            Decimal q = qty.get(pi.Id);
            if (pi.QuantityOnHand != q) upd.add(new ProductItem(Id = pi.Id, QuantityOnHand = q));
        }
        update upd;
    }

    static String key(Id locationId, Id productId) { return String.valueOf(locationId) + ':' + String.valueOf(productId); }
}
