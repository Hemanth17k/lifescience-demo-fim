/**
 * demo_p lightweight FIM demo, Stage 6: everything the Audit Hub needs besides the scan rows (which come from LDS).
 * Cacheable so it works offline once primed. With sharing: the Visit query proves the user can see the audit;
 * expected stock at the Location is then read in system mode (a rep may not see every row of a co-worker's location).
 */
public with sharing class demo_p_AuditController {
    public class Item {
        @AuraEnabled public Id productId;
        @AuraEnabled public String name;
        @AuraEnabled public String catalogNumber;
        @AuraEnabled public String gtin;
        @AuraEnabled public Boolean serialized;
    }
    public class StockRow {
        @AuraEnabled public Id productId;
        @AuraEnabled public String lotNumber;
        @AuraEnabled public String serialNumber;
        @AuraEnabled public Date expirationDate;
        @AuraEnabled public Decimal quantity;
    }
    public class Scope {
        @AuraEnabled public Id visitId;
        @AuraEnabled public String visitName;
        @AuraEnabled public String status;
        @AuraEnabled public String locationName;
        @AuraEnabled public String auditType;
        @AuraEnabled public Date dueDate;
        @AuraEnabled public Id ownerId;
        @AuraEnabled public String ownerName;
        @AuraEnabled public Boolean isAssignee;
        @AuraEnabled public Boolean isOpen;
        @AuraEnabled public List<Item> catalog = new List<Item>();
        @AuraEnabled public List<StockRow> expected = new List<StockRow>();
        @AuraEnabled public Datetime servedAt = Datetime.now();
        /** Expiry tab window (demo_p_Settings__c.demo_p_Expiring_Days__c, default 90); primed with the scope, so it works offline. */
        @AuraEnabled public Integer expiringDays = demo_p_Config.expiringDays();
    }

    @AuraEnabled(cacheable=true)
    public static Scope getAuditScope(Id visitId) {
        Visit v = [SELECT Id, Name, PlaceId, Place.Name, demo_p_Audit_Status__c, demo_p_Audit_Type__c, demo_p_Due_Date__c, OwnerId, Owner.Name
                   FROM Visit WHERE Id = :visitId];
        Scope s = new Scope();
        s.visitId = v.Id; s.visitName = v.Name; s.status = v.demo_p_Audit_Status__c; s.locationName = v.Place == null ? '' : v.Place.Name;
        s.auditType = v.demo_p_Audit_Type__c; s.dueDate = v.demo_p_Due_Date__c; s.ownerId = v.OwnerId; s.ownerName = v.Owner.Name;
        s.isAssignee = v.OwnerId == UserInfo.getUserId();
        s.isOpen = demo_p_AuditLock.OPEN.contains(v.demo_p_Audit_Status__c);
        for (Product2 p : [SELECT Id, Name, demo_p_Catalog_Number__c, demo_p_GTIN__c, demo_p_Is_Serialized__c FROM Product2
                           WHERE IsActive = true AND RecordType.DeveloperName = 'demo_p_Device' AND demo_p_Catalog_Number__c != 'UNKNOWN' ORDER BY Name]) {
            Item i = new Item();
            i.productId = p.Id; i.name = p.Name; i.catalogNumber = p.demo_p_Catalog_Number__c; i.gtin = p.demo_p_GTIN__c;
            i.serialized = p.demo_p_Is_Serialized__c == true;
            s.catalog.add(i);
        }
        s.expected = new Elevated().stockAt(v.PlaceId);
        return s;
    }

    /** Fresh (not cached) scan rows after a change. The LDS related-list wire stays for first load and offline. */
    @AuraEnabled
    public static List<demo_p_Scan_Line__c> getScans(Id visitId) {
        return [SELECT Id, demo_p_Product__c, demo_p_Lot_Number__c, demo_p_Serial_Number__c, demo_p_Expiration_Date__c, demo_p_Quantity__c,
                       demo_p_Capture_Method__c, demo_p_Client_Key__c, demo_p_Row_Type__c
                FROM demo_p_Scan_Line__c WHERE demo_p_Visit__c = :visitId AND demo_p_Row_Type__c = 'Scan' ORDER BY CreatedDate, Id];
    }

    without sharing class Elevated {
        List<StockRow> stockAt(Id placeId) {
            List<StockRow> out = new List<StockRow>();
            for (demo_p_Non_Serialized_Product__c r : [SELECT demo_p_Product__c, demo_p_Lot_Number__c, demo_p_Serial_Number__c, demo_p_Expiration_Date__c,
                                                       demo_p_Quantity__c FROM demo_p_Non_Serialized_Product__c
                                                       WHERE demo_p_Location__c = :placeId AND demo_p_Quantity__c > 0 ORDER BY demo_p_Expiration_Date__c]) {
                StockRow x = new StockRow();
                x.productId = r.demo_p_Product__c; x.lotNumber = r.demo_p_Lot_Number__c; x.serialNumber = r.demo_p_Serial_Number__c;
                x.expirationDate = r.demo_p_Expiration_Date__c; x.quantity = r.demo_p_Quantity__c;
                out.add(x);
            }
            return out;
        }
    }
}
