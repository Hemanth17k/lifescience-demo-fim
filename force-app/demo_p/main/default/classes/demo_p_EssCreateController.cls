/**
 * demo_p lightweight FIM demo, Stage 4: create an ESS (online only, D7; the "New Form" tab / hospital action) and manage its co-owners.
 */
public with sharing class demo_p_EssCreateController {
    public class Option {
        @AuraEnabled public Id value;
        @AuraEnabled public String label;
        Option(Id v, String l) { value = v; label = l; }
    }

    /**
     * Hospitals for the New ESS picker: our Hospital-RT accounts the user can see, plus any account where the user is on the
     * account team as a field rep (TM / ATM / CS): the shared base-demo accounts (2026-12-13). SOQL can't OR a semi-join, so the
     * team rows come first and their account Ids go in as a plain bind list; one Account query (with sharing) dedupes and sorts.
     */
    @AuraEnabled(cacheable=true)
    public static List<Option> getMyHospitals() {
        Set<Id> teamAccounts = new Set<Id>();
        for (AccountTeamMember m : [SELECT AccountId FROM AccountTeamMember WHERE UserId = :UserInfo.getUserId()
                                    AND TeamMemberRole IN :demo_p_EssSharingService.FIELD_ROLES]) {
            teamAccounts.add(m.AccountId);
        }
        List<Option> res = new List<Option>();
        for (Account a : [SELECT Id, Name FROM Account WHERE RecordType.DeveloperName = 'demo_p_Hospital' OR Id IN :teamAccounts ORDER BY Name]) {
            res.add(new Option(a.Id, a.Name));
        }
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

    /** What the New Form success panel shows. */
    public class Created {
        @AuraEnabled public Id visitId;
        @AuraEnabled public String visitName;
        @AuraEnabled public Date visitDate; // demo_p_Visit_Date__c (date only)
        @AuraEnabled public String hospital;
        @AuraEnabled public List<String> coOwners = new List<String>();
    }

    @AuraEnabled
    public static Id createEss(Id accountId, List<Id> coOwnerIds) {
        try {
            return insertEss(accountId, coOwnerIds, null, null, null, null);
        } catch (Exception e) {
            throw aura(e);
        }
    }

    /** New Form: visit date (stored as-is in demo_p_Visit_Date__c), co-owners and the optional Type / Notes / Patient Details. */
    @AuraEnabled
    public static Created createForm(Id accountId, Date visitDate, List<Id> coOwnerIds, String formType, String notes, String patientDetails) {
        try {
            Id visitId = insertEss(accountId, coOwnerIds, visitDate, formType, notes, patientDetails);
            Visit v = [SELECT Id, Name, demo_p_Visit_Date__c, Account.Name FROM Visit WHERE Id = :visitId];
            Created c = new Created();
            c.visitId = v.Id;
            c.visitName = v.Name;
            c.visitDate = v.demo_p_Visit_Date__c;
            c.hospital = v.Account.Name;
            if (coOwnerIds != null && !coOwnerIds.isEmpty()) {
                for (User u : [SELECT Name FROM User WHERE Id IN :coOwnerIds ORDER BY Name]) c.coOwners.add(u.Name);
            }
            return c;
        } catch (Exception e) {
            throw aura(e);
        }
    }

    static Id insertEss(Id accountId, List<Id> coOwnerIds, Date visitDate, String formType, String notes, String patientDetails) {
        Map<Id, Id> trunk = demo_p_ReplenishmentService.trunksByRep(new Set<Id>{ UserInfo.getUserId() });
        if (!trunk.containsKey(UserInfo.getUserId())) throw new EssException('You don\'t have a trunk, so you can\'t create an ESS.');
        // The form's date goes to demo_p_Visit_Date__c unchanged. Visit also requires PlannedVisitStartTime (a datetime): the same day at the
        // current time in the running user's time zone (newInstance and time() both use it), so it never lands on another day.
        Datetime start = visitDate == null ? System.now() : Datetime.newInstance(visitDate, System.now().time());
        Visit v = new Visit(AccountId = accountId, PlaceId = trunk.get(UserInfo.getUserId()), PlannedVisitStartTime = start,
                            demo_p_Visit_Date__c = visitDate == null ? start.date() : visitDate,
                            VisitTypeId = demo_p_Config.essWorkTypeId(), demo_p_ESS_Status__c = 'New',
                            demo_p_Form_Type__c = String.isBlank(formType) ? null : formType.trim(),
                            demo_p_Notes__c = String.isBlank(notes) ? null : notes,
                            demo_p_Patient_Details__c = String.isBlank(patientDetails) ? null : patientDetails);
        v.put('RecordTypeId', demo_p_Config.rtId('Visit', 'demo_p_ESS'));
        insert v;
        insertCoOwners(v.Id, coOwnerIds);
        return v.Id;
    }

    @AuraEnabled
    public static void addCoOwners(Id visitId, List<Id> userIds) {
        try {
            insertCoOwners(visitId, userIds);
        } catch (Exception e) {
            throw aura(e);
        }
    }

    static void insertCoOwners(Id visitId, List<Id> userIds) {
        List<demo_p_ESS_Co_Owner__c> rows = new List<demo_p_ESS_Co_Owner__c>();
        for (Id u : (userIds == null ? new List<Id>() : userIds)) rows.add(new demo_p_ESS_Co_Owner__c(demo_p_Visit__c = visitId, demo_p_User__c = u));
        insert rows;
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
