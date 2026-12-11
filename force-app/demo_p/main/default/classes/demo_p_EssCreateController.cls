/**
 * demo_p lightweight FIM demo, Stage 4: create an ESS (online only, D7) and manage its co-owners.
 */
public with sharing class demo_p_EssCreateController {
    public class Option {
        @AuraEnabled public Id value;
        @AuraEnabled public String label;
        Option(Id v, String l) { value = v; label = l; }
    }

    @AuraEnabled(cacheable=true)
    public static List<Option> getMyHospitals() {
        List<Option> res = new List<Option>();
        for (Account a : [SELECT Id, Name FROM Account WHERE RecordType.DeveloperName = 'demo_p_Hospital' ORDER BY Name]) res.add(new Option(a.Id, a.Name));
        return res;
    }

    @AuraEnabled(cacheable=true)
    public static List<Option> getCoOwnerCandidates(Id accountId) {
        List<Option> res = new List<Option>();
        if (accountId == null) return res;
        Map<Id, String> cand = demo_p_EssSharingService.candidates(accountId);
        cand.remove(UserInfo.getUserId());
        for (User u : [SELECT Id, Name FROM User WHERE Id IN :cand.keySet() ORDER BY Name]) res.add(new Option(u.Id, u.Name + ' (' + cand.get(u.Id) + ')'));
        return res;
    }

    @AuraEnabled
    public static Id createEss(Id accountId, List<Id> coOwnerIds) {
        try {
            Map<Id, Id> trunk = demo_p_ReplenishmentService.trunksByRep(new Set<Id>{ UserInfo.getUserId() });
            if (!trunk.containsKey(UserInfo.getUserId())) throw new EssException('You don\'t have a trunk, so you can\'t create an ESS.');
            Visit v = new Visit(AccountId = accountId, PlaceId = trunk.get(UserInfo.getUserId()), PlannedVisitStartTime = System.now(),
                                VisitTypeId = demo_p_Config.essWorkTypeId(), demo_p_ESS_Status__c = 'New');
            v.put('RecordTypeId', demo_p_Config.rtId('Visit', 'demo_p_ESS'));
            insert v;
            addCoOwners(v.Id, coOwnerIds);
            return v.Id;
        } catch (Exception e) {
            throw aura(e);
        }
    }

    @AuraEnabled
    public static void addCoOwners(Id visitId, List<Id> userIds) {
        try {
            List<demo_p_ESS_Co_Owner__c> rows = new List<demo_p_ESS_Co_Owner__c>();
            for (Id u : (userIds == null ? new List<Id>() : userIds)) rows.add(new demo_p_ESS_Co_Owner__c(demo_p_Visit__c = visitId, demo_p_User__c = u));
            insert rows;
        } catch (Exception e) {
            throw aura(e);
        }
    }

    /** Rows are owned by the co-owner, so the creator removes them through the trigger's checks without sharing. */
    @AuraEnabled
    public static void removeCoOwner(Id coOwnerId) {
        try {
            demo_p_ESS_Co_Owner__c r = [SELECT Id, demo_p_Visit__r.OwnerId FROM demo_p_ESS_Co_Owner__c WHERE Id = :coOwnerId];
            if (r.demo_p_Visit__r.OwnerId != UserInfo.getUserId() && !demo_p_EssLock.exempt()) throw new EssException('Only the ESS creator can remove co-owners.');
            new Elevated().del(r);
        } catch (Exception e) {
            throw aura(e);
        }
    }

    without sharing class Elevated {
        void del(SObject r) { delete r; }
    }

    static AuraHandledException aura(Exception e) {
        String msg = e instanceof DmlException ? ((DmlException) e).getDmlMessage(0) : e.getMessage();
        AuraHandledException a = new AuraHandledException(msg);
        a.setMessage(msg);
        return a;
    }

    public class EssException extends Exception {}
}
