/**
 * demo_p lightweight FIM demo, Stage 4: everything the ESS Hub needs besides the lines (which come from LDS).
 * Cacheable, so it works offline once primed; with sharing, so a rep only sees trunks shared with them.
 */
public with sharing class demo_p_EssController {
    public class StockRow {
        @AuraEnabled public Id id;
        @AuraEnabled public Id productId;
        @AuraEnabled public String lotNumber;
        @AuraEnabled public String serialNumber;
        @AuraEnabled public Date expirationDate;
        @AuraEnabled public Decimal quantity;
    }
    public class Trunk {
        @AuraEnabled public Id ownerId;
        @AuraEnabled public String label;
        @AuraEnabled public Id locationId;
        @AuraEnabled public List<StockRow> rows = new List<StockRow>();
    }
    public class CatalogItem {
        @AuraEnabled public Id productId;
        @AuraEnabled public Id pricebookEntryId;
        @AuraEnabled public String name;
        @AuraEnabled public String catalogNumber;
        @AuraEnabled public String gtin;
        @AuraEnabled public Decimal price;
        @AuraEnabled public Boolean serialized;
    }
    public class CoOwner {
        @AuraEnabled public Id id;
        @AuraEnabled public Id userId;
        @AuraEnabled public String name;
    }
    public class Context {
        @AuraEnabled public Id visitId;
        @AuraEnabled public String visitName;
        @AuraEnabled public String status;
        @AuraEnabled public String hospital;
        @AuraEnabled public Id accountId;
        @AuraEnabled public Id ownerId;
        @AuraEnabled public String ownerName;
        @AuraEnabled public Id orderId;
        @AuraEnabled public Boolean isCreator;
        @AuraEnabled public Boolean isOpen;
        @AuraEnabled public Boolean startedOffline;
        @AuraEnabled public List<CoOwner> coOwners = new List<CoOwner>();
        @AuraEnabled public List<Trunk> trunks = new List<Trunk>();
        @AuraEnabled public List<CatalogItem> catalog = new List<CatalogItem>();
        @AuraEnabled public List<String> reasons = new List<String>();
        @AuraEnabled public List<String> approvalReasons = new List<String>(demo_p_EssService.NEEDS_APPROVAL);
        @AuraEnabled public List<String> noChargeReasons = new List<String>(demo_p_EssService.NO_CHARGE);
        @AuraEnabled public Integer inTransit = 0;
        @AuraEnabled public Datetime servedAt = Datetime.now();
    }

    @AuraEnabled(cacheable=true)
    public static Context getEssContext(Id visitId) {
        Visit v = [SELECT Id, Name, demo_p_ESS_Status__c, AccountId, Account.Name, OwnerId, Owner.Name, demo_p_Order__c, demo_p_Started_Offline__c
                   FROM Visit WHERE Id = :visitId];
        Context c = new Context();
        c.visitId = v.Id; c.visitName = v.Name; c.status = v.demo_p_ESS_Status__c; c.hospital = v.Account.Name; c.accountId = v.AccountId;
        c.ownerId = v.OwnerId; c.ownerName = v.Owner.Name; c.orderId = v.demo_p_Order__c; c.startedOffline = v.demo_p_Started_Offline__c;
        c.isCreator = v.OwnerId == UserInfo.getUserId();
        c.isOpen = demo_p_EssService.OPEN.contains(v.demo_p_ESS_Status__c);

        Map<Id, String> labelByOwner = new Map<Id, String>{ v.OwnerId => (c.isCreator ? 'My trunk' : v.Owner.Name + ' trunk') };
        for (demo_p_ESS_Co_Owner__c r : [SELECT Id, demo_p_User__c, demo_p_User__r.Name FROM demo_p_ESS_Co_Owner__c WHERE demo_p_Visit__c = :visitId ORDER BY demo_p_User__r.Name]) {
            CoOwner co = new CoOwner();
            co.id = r.Id; co.userId = r.demo_p_User__c; co.name = r.demo_p_User__r.Name;
            c.coOwners.add(co);
            labelByOwner.put(r.demo_p_User__c, r.demo_p_User__c == UserInfo.getUserId() ? 'My trunk' : r.demo_p_User__r.Name + ' trunk');
        }
        Map<Id, Trunk> trunkByLoc = new Map<Id, Trunk>();
        for (Schema.Location l : [SELECT Id, demo_p_Rep__c FROM Location WHERE demo_p_Is_Demo__c = true AND LocationType = 'TRUNK' AND demo_p_Rep__c IN :labelByOwner.keySet()]) {
            Trunk t = new Trunk();
            t.ownerId = l.demo_p_Rep__c; t.label = labelByOwner.get(l.demo_p_Rep__c); t.locationId = l.Id;
            trunkByLoc.put(l.Id, t);
        }
        for (demo_p_Non_Serialized_Product__c r : [SELECT Id, demo_p_Location__c, demo_p_Product__c, demo_p_Lot_Number__c, demo_p_Serial_Number__c,
                                                   demo_p_Expiration_Date__c, demo_p_Quantity__c FROM demo_p_Non_Serialized_Product__c
                                                   WHERE demo_p_Location__c IN :trunkByLoc.keySet() AND demo_p_Quantity__c > 0 ORDER BY demo_p_Expiration_Date__c]) {
            StockRow s = new StockRow();
            s.id = r.Id; s.productId = r.demo_p_Product__c; s.lotNumber = r.demo_p_Lot_Number__c; s.serialNumber = r.demo_p_Serial_Number__c;
            s.expirationDate = r.demo_p_Expiration_Date__c; s.quantity = r.demo_p_Quantity__c;
            trunkByLoc.get(r.demo_p_Location__c).rows.add(s);
        }
        // creator's trunk first
        for (Trunk t : trunkByLoc.values()) if (t.ownerId == v.OwnerId) c.trunks.add(t);
        for (Trunk t : trunkByLoc.values()) if (t.ownerId != v.OwnerId) c.trunks.add(t);

        for (PricebookEntry e : [SELECT Id, UnitPrice, Product2Id, Product2.Name, Product2.demo_p_Catalog_Number__c, Product2.demo_p_GTIN__c,
                                 Product2.demo_p_Is_Serialized__c FROM PricebookEntry WHERE Pricebook2.IsStandard = true AND IsActive = true
                                 AND Product2.IsActive = true AND Product2.RecordType.DeveloperName = 'demo_p_Device' ORDER BY Product2.Name]) {
            CatalogItem i = new CatalogItem();
            i.productId = e.Product2Id; i.pricebookEntryId = e.Id; i.name = e.Product2.Name; i.catalogNumber = e.Product2.demo_p_Catalog_Number__c;
            i.gtin = e.Product2.demo_p_GTIN__c; i.price = e.UnitPrice; i.serialized = e.Product2.demo_p_Is_Serialized__c == true;
            c.catalog.add(i);
        }
        for (Schema.PicklistEntry p : OrderItem.demo_p_Reason__c.getDescribe().getPicklistValues()) if (p.isActive()) c.reasons.add(p.getValue());
        c.inTransit = [SELECT COUNT() FROM ProductRequest WHERE demo_p_Visit__c = :visitId AND Status IN ('Submitted', 'In Progress')];
        return c;
    }

    /** Fresh (not cached) lines for the hub after an add / change / delete. The LDS related-list wire stays for first load and offline. */
    @AuraEnabled
    public static List<OrderItem> getLines(Id orderId) {
        return [SELECT Id, Product2Id, PricebookEntryId, UnitPrice, Quantity, demo_p_Lot_Number__c, demo_p_Serial_Number__c,
                       demo_p_Expiration_Date__c, demo_p_Reason__c, demo_p_Replenish__c, demo_p_Stock__c, demo_p_Stock_Owner__c,
                       demo_p_Not_In_Stock__c, demo_p_Approval_Status__c, demo_p_Client_Key__c
                FROM OrderItem WHERE OrderId = :orderId ORDER BY CreatedDate, Id];
    }
}
