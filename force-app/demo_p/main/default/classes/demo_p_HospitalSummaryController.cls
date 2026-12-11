/**
 * demo_p lightweight FIM demo: the summary tiles at the top of the hospital (Account) record page.
 * Cacheable read, with sharing: every count only includes records the running user can see.
 * Stock figures use the same rules as demo_p_InventoryController (demo CONSIGN location, quantity > 0, expired = expiry before today).
 */
public with sharing class demo_p_HospitalSummaryController {
    static final Set<String> AUDIT_RESULT = new Set<String>{ 'Submitted', 'Discrepancy', 'Completed', 'No Scan Submitted' };

    public class Summary {
        @AuraEnabled public Integer openEss = 0;
        @AuraEnabled public Integer essSubmittedThisMonth = 0;
        @AuraEnabled public Integer unitsOnHand = 0;
        @AuraEnabled public Integer expiredUnits = 0;
        @AuraEnabled public Integer openAudits = 0;
        @AuraEnabled public Id lastAuditId;
        @AuraEnabled public String lastAuditStatus;
        @AuraEnabled public Date lastAuditDate;
        @AuraEnabled public Datetime servedAt = Datetime.now();
    }

    @AuraEnabled(cacheable=true)
    public static Summary getSummary(Id accountId) {
        Summary s = new Summary();
        if (accountId == null) return s;

        s.openEss = [SELECT COUNT() FROM Visit WHERE AccountId = :accountId AND RecordType.DeveloperName = 'demo_p_ESS'
                     AND demo_p_ESS_Status__c IN :demo_p_EssService.OPEN];
        s.essSubmittedThisMonth = [SELECT COUNT() FROM Visit WHERE AccountId = :accountId AND RecordType.DeveloperName = 'demo_p_ESS'
                                   AND demo_p_Submitted_On__c = THIS_MONTH];
        s.openAudits = [SELECT COUNT() FROM Visit WHERE AccountId = :accountId AND RecordType.DeveloperName = 'demo_p_Audit'
                        AND demo_p_Audit_Status__c IN :demo_p_AuditLock.OPEN];

        // last audit with a result: date = submitted on, or the due date for audits that were never submitted
        for (Visit v : [SELECT Id, demo_p_Audit_Status__c, demo_p_Submitted_On__c, demo_p_Due_Date__c FROM Visit
                        WHERE AccountId = :accountId AND RecordType.DeveloperName = 'demo_p_Audit' AND demo_p_Audit_Status__c IN :AUDIT_RESULT
                        ORDER BY demo_p_Submitted_On__c DESC NULLS LAST, demo_p_Due_Date__c DESC NULLS LAST LIMIT 50]) {
            Date d = v.demo_p_Submitted_On__c != null ? v.demo_p_Submitted_On__c.date() : v.demo_p_Due_Date__c;
            if (s.lastAuditId == null || (d != null && (s.lastAuditDate == null || d > s.lastAuditDate))) {
                s.lastAuditId = v.Id;
                s.lastAuditStatus = v.demo_p_Audit_Status__c;
                s.lastAuditDate = d;
            }
        }

        Date today = Date.today();
        for (demo_p_Non_Serialized_Product__c r : [SELECT demo_p_Quantity__c, demo_p_Expiration_Date__c FROM demo_p_Non_Serialized_Product__c
                                                   WHERE demo_p_Location__r.demo_p_Account__c = :accountId AND demo_p_Location__r.demo_p_Is_Demo__c = true
                                                   AND demo_p_Location__r.LocationType = 'CONSIGN' AND demo_p_Quantity__c > 0]) {
            Integer q = r.demo_p_Quantity__c.intValue();
            s.unitsOnHand += q;
            if (r.demo_p_Expiration_Date__c != null && r.demo_p_Expiration_Date__c < today) s.expiredUnits += q;
        }
        return s;
    }
}
