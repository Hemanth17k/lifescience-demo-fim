/**
 * demo_p lightweight FIM demo: settings, kill switch and record type helpers.
 * A missing org-default settings record counts as "triggers on".
 */
public without sharing class demo_p_Config {
    /** A rule the user broke; controllers turn it into a readable error. */
    public class DemoException extends Exception {}

    public static final String PREFIX = 'demo_p_';
    @TestVisible static demo_p_Settings__c testSettings;
    static Map<String, Id> rtIdCache = new Map<String, Id>();
    static Map<Schema.SObjectType, Set<Id>> ourRtCache = new Map<Schema.SObjectType, Set<Id>>();

    public static demo_p_Settings__c settings() {
        if (testSettings != null) return testSettings;
        demo_p_Settings__c s = demo_p_Settings__c.getOrgDefaults();
        return s == null ? new demo_p_Settings__c() : s;
    }

    public static Boolean triggersOn() {
        demo_p_Settings__c s = settings();
        return s.Id == null || s.demo_p_Triggers_On__c == true;
    }

    public static Integer expiringDays() {
        Decimal d = settings().demo_p_Expiring_Days__c;
        return d == null ? 90 : d.intValue();
    }

    public static Id backOfficeUserId() { return toId(settings().demo_p_Back_Office_User__c); }
    public static Id essWorkTypeId() { return toId(settings().demo_p_ESS_WorkType_Id__c); }
    public static Id auditWorkTypeId() { return toId(settings().demo_p_Audit_WorkType_Id__c); }

    /** Record type Id by object + DeveloperName, or null. */
    public static Id rtId(String sobjectName, String developerName) {
        String key = sobjectName + '.' + developerName;
        if (!rtIdCache.containsKey(key)) {
            Schema.RecordTypeInfo info = Schema.describeSObjects(new List<String>{ sobjectName })[0]
                .getRecordTypeInfosByDeveloperName().get(developerName);
            rtIdCache.put(key, info == null ? null : info.getRecordTypeId());
        }
        return rtIdCache.get(key);
    }

    /** Ids of every record type on the object whose DeveloperName starts with demo_p_. */
    public static Set<Id> ourRecordTypeIds(Schema.SObjectType t) {
        if (!ourRtCache.containsKey(t)) {
            Set<Id> ids = new Set<Id>();
            for (Schema.RecordTypeInfo i : t.getDescribe().getRecordTypeInfos()) {
                if (i.getDeveloperName() != null && i.getDeveloperName().startsWith(PREFIX)) ids.add(i.getRecordTypeId());
            }
            ourRtCache.put(t, ids);
        }
        return ourRtCache.get(t);
    }

    public static Boolean hasOurRecordType(SObject rec) {
        Object rt = rec.get('RecordTypeId');
        return rt != null && ourRecordTypeIds(rec.getSObjectType()).contains((Id) rt);
    }

    public static Boolean isEssVisit(SObject v) { return recordTypeIs(v, 'Visit', 'demo_p_ESS'); }
    public static Boolean isAuditVisit(SObject v) { return recordTypeIs(v, 'Visit', 'demo_p_Audit'); }
    public static Boolean isOurLocation(SObject l) { return l.get('demo_p_Is_Demo__c') == true; }

    static Boolean recordTypeIs(SObject rec, String sobjectName, String developerName) {
        Object rt = rec.get('RecordTypeId');
        return rt != null && rt == rtId(sobjectName, developerName);
    }

    static Id toId(String s) {
        if (String.isBlank(s)) return null;
        try { return Id.valueOf(s.trim()); } catch (Exception e) { return null; }
    }
}
