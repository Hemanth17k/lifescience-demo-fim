/**
 * demo_p lightweight FIM demo, Stage 3: read-only data for the Trunk Inventory and Hospital Inventory tabs.
 * Cacheable (works offline once primed online), with sharing (users only see what they may see).
 * Every answer carries servedAt for the data-age chip.
 */
public with sharing class demo_p_InventoryController {

    public class StockRow {
        @AuraEnabled public Id id;
        @AuraEnabled public Id productId;
        @AuraEnabled public String productName;
        @AuraEnabled public String catalogNumber;
        @AuraEnabled public String lotNumber;
        @AuraEnabled public String serialNumber;
        @AuraEnabled public Date expirationDate;
        @AuraEnabled public Decimal quantity;
        @AuraEnabled public String band;
    }
    public class Place {
        @AuraEnabled public Id id;
        @AuraEnabled public String name;
        @AuraEnabled public Id ownerId;
        @AuraEnabled public String ownerName;
        @AuraEnabled public Boolean isMine;
        @AuraEnabled public Id accountId;
        @AuraEnabled public String accountName;
        @AuraEnabled public Integer expired = 0;
        @AuraEnabled public Integer expiring = 0;
        @AuraEnabled public Integer ok = 0;
        @AuraEnabled public Integer inTransit = 0;
        @AuraEnabled public List<StockRow> rows = new List<StockRow>();
    }
    public class Result {
        @AuraEnabled public List<Place> places = new List<Place>();
        @AuraEnabled public Datetime servedAt = Datetime.now();
    }

    /** Trunks the user can see: their own first, then shared (read-only). Includes in-transit replenishment counts. */
    @AuraEnabled(cacheable=true)
    public static Result getTrunks() {
        List<Schema.Location> locs = [SELECT Id, Name, OwnerId, Owner.Name FROM Location
                                      WHERE demo_p_Is_Demo__c = true AND LocationType = 'TRUNK' ORDER BY Name];
        Result res = build(locs);
        Map<Id, Place> byId = new Map<Id, Place>();
        for (Place p : res.places) byId.put(p.id, p);
        if (!byId.isEmpty()) {
            for (AggregateResult ar : [SELECT DestinationLocationId loc, COUNT(Id) n FROM ProductRequest
                                       WHERE RecordType.DeveloperName = 'demo_p_Replenishment' AND Status = 'In Progress'
                                       AND DestinationLocationId IN :byId.keySet() GROUP BY DestinationLocationId]) {
                byId.get((Id) ar.get('loc')).inTransit = (Integer) ar.get('n');
            }
        }
        // own trunk first
        List<Place> mine = new List<Place>(), others = new List<Place>();
        for (Place p : res.places) { if (p.isMine) mine.add(p); else others.add(p); }
        mine.addAll(others);
        res.places = mine;
        return res;
    }

    /**
     * Hospitals the user can see, each with its consignment stock, sorted by hospital name:
     *  - every demo_p_Hospital account (an empty entry when none of its consignment is visible);
     *  - non-Hospital accounts with a team row in our roles whose consignment the user can see (the shared base-demo
     *    accounts, 2026-12-13). Those are listed only through their consignment, never as empty entries.
     */
    @AuraEnabled(cacheable=true)
    public static Result getHospitals() {
        List<Schema.Location> consigns = [SELECT Id, Name, OwnerId, Owner.Name, demo_p_Account__c, demo_p_Account__r.Name FROM Location
                                          WHERE demo_p_Is_Demo__c = true AND LocationType = 'CONSIGN' AND demo_p_Account__c != null
                                          ORDER BY demo_p_Account__r.Name, Name];
        Set<Id> consignAccounts = new Set<Id>();
        for (Schema.Location l : consigns) consignAccounts.add(l.demo_p_Account__c);
        Set<Id> teamAccounts = new Set<Id>();
        if (!consignAccounts.isEmpty()) {
            for (AccountTeamMember m : [SELECT AccountId FROM AccountTeamMember WHERE AccountId IN :consignAccounts
                                        AND TeamMemberRole IN :demo_p_InventoryService.TEAM_ROLES]) {
                teamAccounts.add(m.AccountId);
            }
        }
        Map<Id, Account> hospitals = new Map<Id, Account>([SELECT Id, Name, RecordType.DeveloperName FROM Account
                                                           WHERE RecordType.DeveloperName = 'demo_p_Hospital' OR Id IN :teamAccounts ORDER BY Name]);
        List<Schema.Location> locs = new List<Schema.Location>();
        for (Schema.Location l : consigns) if (hospitals.containsKey(l.demo_p_Account__c)) locs.add(l);
        Result res = build(locs);
        Set<Id> withStock = new Set<Id>();
        for (Place p : res.places) withStock.add(p.accountId);
        for (Account a : hospitals.values()) {
            if (withStock.contains(a.Id) || a.RecordType == null || a.RecordType.DeveloperName != 'demo_p_Hospital') continue;
            Place p = new Place();
            p.accountId = a.Id; p.accountName = a.Name; p.name = a.Name; p.isMine = false;
            res.places.add(p);
        }
        return res;
    }

    static Result build(List<Schema.Location> locs) {
        Result res = new Result();
        Id me = UserInfo.getUserId();
        Integer expiringDays = demo_p_Config.expiringDays();
        Map<Id, Place> byId = new Map<Id, Place>();
        for (Schema.Location l : locs) {
            Place p = new Place();
            p.id = l.Id; p.name = l.Name; p.ownerId = l.OwnerId; p.ownerName = l.Owner.Name; p.isMine = (l.OwnerId == me);
            if (l.getPopulatedFieldsAsMap().containsKey('demo_p_Account__c')) {
                p.accountId = l.demo_p_Account__c;
                p.accountName = l.demo_p_Account__r == null ? null : l.demo_p_Account__r.Name;
            }
            byId.put(l.Id, p);
            res.places.add(p);
        }
        if (byId.isEmpty()) return res;
        Date today = Date.today();
        for (demo_p_Non_Serialized_Product__c r : [SELECT Id, demo_p_Location__c, demo_p_Product__c, demo_p_Product__r.Name, demo_p_Product__r.demo_p_Catalog_Number__c,
                                                     demo_p_Lot_Number__c, demo_p_Serial_Number__c, demo_p_Expiration_Date__c, demo_p_Quantity__c
                                                   FROM demo_p_Non_Serialized_Product__c
                                                   WHERE demo_p_Location__c IN :byId.keySet() AND demo_p_Quantity__c > 0
                                                   ORDER BY demo_p_Product__r.Name, demo_p_Expiration_Date__c]) {
            StockRow s = new StockRow();
            s.id = r.Id; s.productId = r.demo_p_Product__c; s.productName = r.demo_p_Product__r.Name;
            s.catalogNumber = r.demo_p_Product__r.demo_p_Catalog_Number__c; s.lotNumber = r.demo_p_Lot_Number__c;
            s.serialNumber = r.demo_p_Serial_Number__c; s.expirationDate = r.demo_p_Expiration_Date__c; s.quantity = r.demo_p_Quantity__c;
            s.band = band(r.demo_p_Expiration_Date__c, today, expiringDays);
            Place p = byId.get(r.demo_p_Location__c);
            p.rows.add(s);
            Integer q = r.demo_p_Quantity__c.intValue();
            if (s.band == 'Expired') p.expired += q; else if (s.band == 'Expiring') p.expiring += q; else p.ok += q;
        }
        return res;
    }

    @TestVisible
    static String band(Date expiry, Date today, Integer expiringDays) {
        if (expiry == null) return 'OK';
        if (expiry < today) return 'Expired';
        if (today.daysBetween(expiry) <= expiringDays) return 'Expiring';
        return 'OK';
    }
}
