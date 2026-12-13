/**
 * demo_p lightweight FIM demo, Stage 4 (D22): ESS co-owners. Each co-owner row gives that user Read on the ESS Visit
 * and its Order (Manual shares; lines follow the Order). Rows are owned by the co-owner.
 * The Order comes right after the create (2026-12-13): rows added before it only share the Visit here, and
 * demo_p_EssService.ensureOrders shares the Order with them once it exists (shareOrders).
 */
public without sharing class demo_p_EssSharingService {
    public static final Set<String> FIELD_ROLES = new Set<String>{ 'TM', 'ATM', 'CS' };

    public static void run() {
        if (Trigger.isBefore && Trigger.isInsert) beforeInsert((List<demo_p_ESS_Co_Owner__c>) Trigger.new);
        else if (Trigger.isBefore && Trigger.isDelete) beforeDelete((List<demo_p_ESS_Co_Owner__c>) Trigger.old);
        else if (Trigger.isAfter && Trigger.isInsert) share((List<demo_p_ESS_Co_Owner__c>) Trigger.new);
        else if (Trigger.isAfter && Trigger.isDelete) unshare((List<demo_p_ESS_Co_Owner__c>) Trigger.old);
    }

    /**
     * Field reps on the hospital's team (TM / ATM / CS). The account owner counts as TM only on our Hospital-RT accounts (owned by
     * the TM). The shared base-demo accounts are owned by other demos' users: there the TM comes from a team row like everyone else.
     */
    public static Map<Id, String> candidates(Id accountId) {
        Map<Id, String> res = new Map<Id, String>();
        Account a = [SELECT OwnerId, RecordType.DeveloperName FROM Account WHERE Id = :accountId];
        if (a.RecordType != null && a.RecordType.DeveloperName == 'demo_p_Hospital') res.put(a.OwnerId, 'TM');
        for (AccountTeamMember m : [SELECT UserId, TeamMemberRole FROM AccountTeamMember WHERE AccountId = :accountId
                                    AND TeamMemberRole IN :FIELD_ROLES AND User.IsActive = true]) {
            res.put(m.UserId, m.TeamMemberRole);
        }
        return res;
    }

    static Map<Id, Visit> visitsOf(List<demo_p_ESS_Co_Owner__c> rows) {
        Set<Id> ids = new Set<Id>();
        for (demo_p_ESS_Co_Owner__c r : rows) ids.add(r.demo_p_Visit__c);
        return new Map<Id, Visit>([SELECT Id, OwnerId, AccountId, demo_p_ESS_Status__c, demo_p_Order__c, RecordType.DeveloperName FROM Visit WHERE Id IN :ids]);
    }

    static void beforeInsert(List<demo_p_ESS_Co_Owner__c> rows) {
        Map<Id, Visit> visits = visitsOf(rows);
        Map<Id, Map<Id, String>> candByAccount = new Map<Id, Map<Id, String>>();
        Boolean exempt = demo_p_EssLock.exempt();
        for (demo_p_ESS_Co_Owner__c r : rows) {
            Visit v = visits.get(r.demo_p_Visit__c);
            if (v == null || v.RecordType.DeveloperName != 'demo_p_ESS') { r.addError('Co-owners can only be added to an ESS.'); continue; }
            if (!demo_p_EssService.OPEN.contains(v.demo_p_ESS_Status__c) && !exempt) { r.addError(demo_p_EssLock.MSG); continue; }
            if (v.OwnerId != UserInfo.getUserId() && !exempt) { r.addError('Only the ESS creator can add co-owners.'); continue; }
            if (r.demo_p_User__c == v.OwnerId) { r.addError('The creator is already the owner of this ESS.'); continue; }
            if (!candByAccount.containsKey(v.AccountId)) candByAccount.put(v.AccountId, candidates(v.AccountId));
            if (!candByAccount.get(v.AccountId).containsKey(r.demo_p_User__c)) { r.addError('Co-owners must be field reps on this hospital\'s team.'); continue; }
            r.OwnerId = r.demo_p_User__c;
            r.demo_p_Unique_Key__c = r.demo_p_Visit__c + '|' + r.demo_p_User__c;
        }
    }

    static void beforeDelete(List<demo_p_ESS_Co_Owner__c> rows) {
        Map<Id, Visit> visits = visitsOf(rows);
        Set<String> used = new Set<String>();
        for (OrderItem l : [SELECT Order.demo_p_Visit__c, demo_p_Stock_Owner__c FROM OrderItem
                            WHERE Order.demo_p_Visit__c IN :visits.keySet() AND demo_p_Stock_Owner__c != null]) {
            used.add(l.Order.demo_p_Visit__c + '|' + l.demo_p_Stock_Owner__c);
        }
        Boolean exempt = demo_p_EssLock.exempt();
        for (demo_p_ESS_Co_Owner__c r : rows) {
            Visit v = visits.get(r.demo_p_Visit__c);
            if (v != null && !demo_p_EssService.OPEN.contains(v.demo_p_ESS_Status__c) && !exempt) { r.addError(demo_p_EssLock.MSG); continue; }
            if (used.contains(r.demo_p_Visit__c + '|' + r.demo_p_User__c)) r.addError('A line on this ESS uses this co-owner\'s stock. Remove that line first.');
        }
    }

    /**
     * The ESS's Order, read with the Visit locked (2026-12-13). The Order is made right after the create
     * (demo_p_EssService.ensureOrders, which holds the same lock and then shares it with every co-owner row), so a co-owner
     * added or removed meanwhile either sees the linked Order here or is seen by it: never neither.
     */
    static Map<Id, Visit> lockedVisits(List<demo_p_ESS_Co_Owner__c> rows) {
        Set<Id> ids = new Set<Id>();
        for (demo_p_ESS_Co_Owner__c r : rows) ids.add(r.demo_p_Visit__c);
        return new Map<Id, Visit>([SELECT Id, demo_p_Order__c FROM Visit WHERE Id IN :ids FOR UPDATE]);
    }

    /** demo_p_EssService.ensureOrders: Read on each new Order for every co-owner of its Visit (rows added before the Order existed). */
    public static void shareOrders(Map<Id, Id> orderByVisit) {
        List<OrderShare> shares = new List<OrderShare>();
        for (demo_p_ESS_Co_Owner__c r : [SELECT demo_p_Visit__c, demo_p_User__c FROM demo_p_ESS_Co_Owner__c
                                         WHERE demo_p_Visit__c IN :orderByVisit.keySet() AND demo_p_User__c != null]) {
            shares.add(new OrderShare(OrderId = orderByVisit.get(r.demo_p_Visit__c), UserOrGroupId = r.demo_p_User__c, OrderAccessLevel = 'Read', RowCause = 'Manual'));
        }
        Database.insert(shares, false); // a user who already has access (e.g. through the hierarchy) needs no share
    }

    static void share(List<demo_p_ESS_Co_Owner__c> rows) {
        Map<Id, Visit> visits = lockedVisits(rows);
        List<SObject> shares = new List<SObject>();
        for (demo_p_ESS_Co_Owner__c r : rows) {
            Visit v = visits.get(r.demo_p_Visit__c);
            shares.add(new VisitShare(ParentId = v.Id, UserOrGroupId = r.demo_p_User__c, AccessLevel = 'Read', RowCause = 'Manual'));
            if (v.demo_p_Order__c != null) shares.add(new OrderShare(OrderId = v.demo_p_Order__c, UserOrGroupId = r.demo_p_User__c, OrderAccessLevel = 'Read', RowCause = 'Manual'));
        }
        Database.insert(shares, false); // a user who already has access (e.g. through the hierarchy) needs no share
    }

    static void unshare(List<demo_p_ESS_Co_Owner__c> rows) {
        Map<Id, Visit> visits = lockedVisits(rows);
        Set<Id> users = new Set<Id>(), orderIds = new Set<Id>();
        for (demo_p_ESS_Co_Owner__c r : rows) {
            users.add(r.demo_p_User__c);
            if (visits.containsKey(r.demo_p_Visit__c) && visits.get(r.demo_p_Visit__c).demo_p_Order__c != null) orderIds.add(visits.get(r.demo_p_Visit__c).demo_p_Order__c);
        }
        Set<String> gone = new Set<String>();
        for (demo_p_ESS_Co_Owner__c r : rows) {
            gone.add(r.demo_p_Visit__c + '|' + r.demo_p_User__c);
            if (visits.containsKey(r.demo_p_Visit__c)) gone.add(visits.get(r.demo_p_Visit__c).demo_p_Order__c + '|' + r.demo_p_User__c);
        }
        List<SObject> del = new List<SObject>();
        for (VisitShare s : [SELECT Id, ParentId, UserOrGroupId FROM VisitShare WHERE ParentId IN :visits.keySet() AND UserOrGroupId IN :users AND RowCause = 'Manual']) {
            if (gone.contains(s.ParentId + '|' + s.UserOrGroupId)) del.add(s);
        }
        for (OrderShare s : [SELECT Id, OrderId, UserOrGroupId FROM OrderShare WHERE OrderId IN :orderIds AND UserOrGroupId IN :users AND RowCause = 'Manual']) {
            if (gone.contains(s.OrderId + '|' + s.UserOrGroupId)) del.add(s);
        }
        Database.delete(del, false);
    }
}
