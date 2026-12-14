/**
 * demo_p lightweight FIM demo, Stage 6: create audits (Recon Admin button, scenario job) and the overdue sweep.
 */
public without sharing class demo_p_AuditService {
    /** One audit of a demo Location. Assignee defaults to the Location owner (trunk rep, or the hospital's TM). */
    public static Id create(Id locationId, Date dueDate, Id assigneeId, String scenario) {
        List<Schema.Location> locs = [SELECT Id, OwnerId, demo_p_Is_Demo__c, LocationType FROM Location WHERE Id = :locationId];
        if (locs.isEmpty() || locs[0].demo_p_Is_Demo__c != true) throw new demo_p_Config.DemoException('Audits can only be created on Field Inventory locations.');
        if (locs[0].LocationType != 'TRUNK' && locs[0].LocationType != 'CONSIGN') throw new demo_p_Config.DemoException('Only trunks and hospital consignment locations can be audited.');
        // PlannedVisitStartTime is required on Visit. Set it here, not only in the trigger default (demo_p_AuditHooks), so Create
        // Audit also works while the kill switch is off (2026-12-13: "Planned Start Time is needed" during a release window).
        Visit v = new Visit(PlaceId = locationId, demo_p_Due_Date__c = dueDate == null ? Date.today().addDays(7) : dueDate,
                            OwnerId = assigneeId == null ? locs[0].OwnerId : assigneeId, demo_p_Scenario__c = scenario,
                            PlannedVisitStartTime = System.now());
        v.put('RecordTypeId', demo_p_Config.rtId('Visit', 'demo_p_Audit'));
        insert v;
        return v.Id;
    }

    /** Audits past their due date that were never submitted -> No Scan Submitted. Returns how many changed. */
    public static Integer sweepOverdue() {
        List<Visit> late = new List<Visit>();
        for (Visit v : [SELECT Id FROM Visit WHERE RecordType.DeveloperName = 'demo_p_Audit' AND demo_p_Audit_Status__c IN :demo_p_AuditLock.OPEN
                        AND demo_p_Due_Date__c < TODAY]) {
            late.add(new Visit(Id = v.Id, demo_p_Audit_Status__c = 'No Scan Submitted'));
        }
        demo_p_AuditLock.withBypass(late);
        return late.size();
    }
}
