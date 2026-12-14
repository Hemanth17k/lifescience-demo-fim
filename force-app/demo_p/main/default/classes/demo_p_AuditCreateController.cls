/**
 * demo_p lightweight FIM demo, Stage 6: "Create Audit" quick action on a Location (Recon Admin).
 */
public with sharing class demo_p_AuditCreateController {
    public class Option {
        @AuraEnabled public String label;
        @AuraEnabled public String value;
    }
    public class Defaults {
        @AuraEnabled public Boolean allowed = false;
        @AuraEnabled public Boolean auditable = false;
        @AuraEnabled public String locationName;
        @AuraEnabled public String auditType;
        @AuraEnabled public Id assigneeId;
        @AuraEnabled public Date dueDate = Date.today().addDays(7);
        @AuraEnabled public List<Option> assignees = new List<Option>();
        @AuraEnabled public Integer openAudits = 0;
    }

    @AuraEnabled
    public static Defaults getDefaults(Id locationId) {
        Defaults d = new Defaults();
        d.allowed = FeatureManagement.checkPermission('demo_p_Recon_Admin');
        Schema.Location l = [SELECT Id, Name, OwnerId, LocationType, demo_p_Is_Demo__c FROM Location WHERE Id = :locationId];
        d.locationName = l.Name;
        d.auditable = l.demo_p_Is_Demo__c == true && (l.LocationType == 'TRUNK' || l.LocationType == 'CONSIGN');
        d.auditType = l.LocationType == 'TRUNK' ? 'Trunk' : 'Consignment';
        d.assigneeId = l.OwnerId;
        for (User u : [SELECT Id, Name FROM User WHERE IsActive = true AND Profile.Name = 'demo_p Field User' ORDER BY Name]) {
            Option o = new Option();
            o.label = u.Name; o.value = u.Id;
            d.assignees.add(o);
        }
        d.openAudits = [SELECT COUNT() FROM Visit WHERE PlaceId = :locationId AND RecordType.DeveloperName = 'demo_p_Audit'
                        AND demo_p_Audit_Status__c IN :demo_p_AuditLock.OPEN];
        return d;
    }

    @AuraEnabled
    public static Id create(Id locationId, Date dueDate, Id assigneeId) {
        try {
            if (!FeatureManagement.checkPermission('demo_p_Recon_Admin')) throw new demo_p_Config.DemoException('Only Recon Admin can create audits.');
            if (dueDate != null && dueDate < Date.today()) throw new demo_p_Config.DemoException('The due date is in the past.');
            return demo_p_AuditService.create(locationId, dueDate, assigneeId, null);
        } catch (Exception e) {
            String m = e instanceof DmlException ? ((DmlException) e).getDmlMessage(0) : e.getMessage();
            AuraHandledException a = new AuraHandledException(m);
            a.setMessage(m);
            throw a;
        }
    }
}
