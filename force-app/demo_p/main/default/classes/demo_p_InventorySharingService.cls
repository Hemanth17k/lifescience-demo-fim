/**
 * demo_p lightweight FIM demo, Stage 3: Read sharing of trunks and hospital stock through hospital account teams.
 *  - CONSIGN (+ ProductItems + stock rows): Read to every team member of its hospital, except the owner.
 *    On a non-Hospital account (the shared base-demo accounts, 2026-12-13): Read to its active team members in our roles
 *    (demo_p_InventoryService.TEAM_ROLES), except the owner. The account's own owner (another demo's user) gets nothing.
 *  - TRUNK   (+ children): Read to everyone who shares at least one demo_p_Hospital account with the trunk's owner
 *    (team member or hospital owner), except the owner. Non-Hospital accounts never share trunks.
 * Synchronous, Manual row cause, recomputed from scratch for the given Locations (tiny data).
 */
public without sharing class demo_p_InventorySharingService {
    public static final String READ = 'Read';

    /** Recompute for the given Locations (non-demo Locations are ignored). */
    public static void recompute(Set<Id> locationIds) {
        locationIds.remove(null);
        if (locationIds.isEmpty()) return;
        List<Schema.Location> locs = [SELECT Id, OwnerId, LocationType, demo_p_Account__c, demo_p_Rep__c FROM Location
                                      WHERE Id IN :locationIds AND demo_p_Is_Demo__c = true];
        if (locs.isEmpty()) return;

        // hospital -> people (team members + owner); person -> hospitals
        Map<Id, Set<Id>> teamOf = new Map<Id, Set<Id>>();
        Map<Id, Set<Id>> hospitalsOf = new Map<Id, Set<Id>>();
        Set<Id> hospitalIds = new Set<Id>();
        for (Account a : [SELECT Id, OwnerId FROM Account WHERE RecordType.DeveloperName = 'demo_p_Hospital']) {
            hospitalIds.add(a.Id);
            add(teamOf, a.Id, a.OwnerId);
            add(hospitalsOf, a.OwnerId, a.Id);
        }
        for (AccountTeamMember m : [SELECT AccountId, UserId FROM AccountTeamMember WHERE AccountId IN :hospitalIds AND User.IsActive = true]) {
            add(teamOf, m.AccountId, m.UserId);
            add(hospitalsOf, m.UserId, m.AccountId);
        }

        // CONSIGN on non-Hospital accounts: team rows in our roles only; kept out of hospitalsOf, so no trunk sharing through them
        Set<Id> otherAccounts = new Set<Id>();
        for (Schema.Location l : locs) {
            if (l.LocationType == demo_p_InventoryService.CONSIGN && l.demo_p_Account__c != null && !hospitalIds.contains(l.demo_p_Account__c)) {
                otherAccounts.add(l.demo_p_Account__c);
            }
        }
        Map<Id, Set<Id>> teamOfOther = new Map<Id, Set<Id>>();
        if (!otherAccounts.isEmpty()) {
            for (AccountTeamMember m : [SELECT AccountId, UserId FROM AccountTeamMember WHERE AccountId IN :otherAccounts
                                        AND TeamMemberRole IN :demo_p_InventoryService.TEAM_ROLES AND User.IsActive = true]) {
                add(teamOfOther, m.AccountId, m.UserId);
            }
        }

        Map<Id, Set<Id>> readers = new Map<Id, Set<Id>>(); // locationId -> users
        for (Schema.Location l : locs) {
            Set<Id> r = new Set<Id>();
            if (l.LocationType == demo_p_InventoryService.CONSIGN) {
                if (teamOf.containsKey(l.demo_p_Account__c)) r.addAll(teamOf.get(l.demo_p_Account__c));
                else if (teamOfOther.containsKey(l.demo_p_Account__c)) r.addAll(teamOfOther.get(l.demo_p_Account__c));
            } else if (l.LocationType == demo_p_InventoryService.TRUNK && hospitalsOf.containsKey(l.OwnerId)) {
                for (Id h : hospitalsOf.get(l.OwnerId)) r.addAll(teamOf.get(h));
            }
            r.remove(l.OwnerId);
            readers.put(l.Id, r);
        }

        Map<Id, Schema.Location> locById = new Map<Id, Schema.Location>(locs);
        List<ProductItem> pis = [SELECT Id, LocationId, OwnerId FROM ProductItem WHERE LocationId IN :locById.keySet()];
        List<demo_p_Non_Serialized_Product__c> rows = [SELECT Id, demo_p_Location__c, OwnerId FROM demo_p_Non_Serialized_Product__c WHERE demo_p_Location__c IN :locById.keySet()];

        // remove our old Manual shares
        delete [SELECT Id FROM LocationShare WHERE ParentId IN :locById.keySet() AND RowCause = 'Manual'];
        if (!pis.isEmpty()) delete [SELECT Id FROM ProductItemShare WHERE ParentId IN :pis AND RowCause = 'Manual'];
        if (!rows.isEmpty()) delete [SELECT Id FROM demo_p_Non_Serialized_Product__Share WHERE ParentId IN :rows AND RowCause = 'Manual'];

        List<LocationShare> ls = new List<LocationShare>();
        List<ProductItemShare> ps = new List<ProductItemShare>();
        List<demo_p_Non_Serialized_Product__Share> ns = new List<demo_p_Non_Serialized_Product__Share>();
        for (Schema.Location l : locs) {
            for (Id u : readers.get(l.Id)) ls.add(new LocationShare(ParentId = l.Id, UserOrGroupId = u, AccessLevel = READ, RowCause = 'Manual'));
        }
        for (ProductItem pi : pis) {
            for (Id u : readers.get(pi.LocationId)) if (u != pi.OwnerId) ps.add(new ProductItemShare(ParentId = pi.Id, UserOrGroupId = u, AccessLevel = READ, RowCause = 'Manual'));
        }
        for (demo_p_Non_Serialized_Product__c r : rows) {
            for (Id u : readers.get(r.demo_p_Location__c)) if (u != r.OwnerId) ns.add(new demo_p_Non_Serialized_Product__Share(ParentId = r.Id, UserOrGroupId = u, AccessLevel = READ, RowCause = 'Manual'));
        }
        Database.insert(ls, false);
        Database.insert(ps, false);
        Database.insert(ns, false);
    }

    /** Locations affected when team membership of these hospitals changes for these users. */
    public static Set<Id> locationsForTeamChange(Set<Id> accountIds, Set<Id> userIds) {
        Set<Id> people = new Set<Id>(userIds);
        for (AccountTeamMember m : [SELECT UserId FROM AccountTeamMember WHERE AccountId IN :accountIds]) people.add(m.UserId);
        for (Account a : [SELECT OwnerId FROM Account WHERE Id IN :accountIds]) people.add(a.OwnerId);
        Set<Id> ids = new Set<Id>();
        for (Schema.Location l : [SELECT Id FROM Location WHERE demo_p_Is_Demo__c = true AND
                                  ((LocationType = 'CONSIGN' AND demo_p_Account__c IN :accountIds) OR (LocationType = 'TRUNK' AND OwnerId IN :people))]) {
            ids.add(l.Id);
        }
        return ids;
    }

    /** Our CONSIGN Locations on these accounts. For non-Hospital accounts a team change affects only these, never trunks. */
    public static Set<Id> consignmentsAt(Set<Id> accountIds) {
        Set<Id> ids = new Set<Id>();
        if (accountIds == null || accountIds.isEmpty()) return ids;
        for (Schema.Location l : [SELECT Id FROM Location WHERE demo_p_Is_Demo__c = true AND LocationType = 'CONSIGN' AND demo_p_Account__c IN :accountIds]) {
            ids.add(l.Id);
        }
        return ids;
    }

    static void add(Map<Id, Set<Id>> m, Id k, Id v) {
        if (k == null || v == null) return;
        if (!m.containsKey(k)) m.put(k, new Set<Id>());
        m.get(k).add(v);
    }
}
