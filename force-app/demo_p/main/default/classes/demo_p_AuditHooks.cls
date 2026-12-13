/**
 * demo_p lightweight FIM demo, Stage 6: Audit branch of the Visit trigger.
 *  - before insert: defaults (status New, WorkType, start time, Visitor = owner, type from the Location)
 *  - before update: rep lock + Submitted On stamp
 *  - after insert: bell to the assignee
 *  - after update: into Submitted -> tally (same path for an offline sync), then the audit report PDF job (§6.8);
 *    Discrepancy -> Completed (the office reconciled) -> the PDF again as a new version, no email
 */
public without sharing class demo_p_AuditHooks {
    public static void run(List<Visit> audits, Map<Id, Visit> olds) {
        if (Trigger.isBefore && Trigger.isInsert) beforeInsert(audits);
        if (Trigger.isBefore && Trigger.isUpdate) {
            demo_p_AuditLock.checkVisits(audits, olds);
            for (Visit v : audits) {
                if (v.demo_p_Audit_Status__c == 'Submitted' && olds.get(v.Id).demo_p_Audit_Status__c != 'Submitted' && v.demo_p_Submitted_On__c == null) {
                    v.demo_p_Submitted_On__c = System.now();
                }
            }
        }
        if (Trigger.isAfter && Trigger.isInsert) bellAssigned(audits);
        if (Trigger.isAfter && Trigger.isUpdate) {
            Set<Id> submitted = new Set<Id>(), reconciled = new Set<Id>();
            for (Visit v : audits) {
                if (v.demo_p_Audit_Status__c == 'Submitted' && demo_p_AuditLock.OPEN.contains(olds.get(v.Id).demo_p_Audit_Status__c)) submitted.add(v.Id);
                if (v.demo_p_Audit_Status__c == 'Completed' && olds.get(v.Id).demo_p_Audit_Status__c == 'Discrepancy') reconciled.add(v.Id);
            }
            if (!submitted.isEmpty()) {
                demo_p_AuditTallyService.onSubmit(submitted);
                demo_p_AuditPdfJob.enqueueSubmitted(submitted); // §6.8 audit report PDF + email, after the tally
            }
            if (!reconciled.isEmpty()) demo_p_AuditPdfJob.enqueueReconciled(reconciled); // office reconciled: new PDF version, no email
        }
    }

    static void beforeInsert(List<Visit> audits) {
        Set<Id> locIds = new Set<Id>();
        for (Visit v : audits) if (v.PlaceId != null) locIds.add(v.PlaceId);
        Map<Id, Schema.Location> locs = new Map<Id, Schema.Location>([SELECT Id, LocationType, demo_p_Account__c FROM Location WHERE Id IN :locIds]);
        for (Visit v : audits) {
            if (String.isBlank(v.demo_p_Audit_Status__c)) v.demo_p_Audit_Status__c = 'New';
            if (v.VisitTypeId == null) v.VisitTypeId = demo_p_Config.auditWorkTypeId();
            if (v.PlannedVisitStartTime == null) v.PlannedVisitStartTime = System.now();
            demo_p_EssService.defaultVisitor(v);
            Schema.Location l = locs.get(v.PlaceId);
            if (l == null) continue;
            if (String.isBlank(v.demo_p_Audit_Type__c)) v.demo_p_Audit_Type__c = l.LocationType == 'TRUNK' ? 'Trunk' : 'Consignment';
            if (v.AccountId == null && l.demo_p_Account__c != null) v.AccountId = l.demo_p_Account__c;
        }
    }

    static void bellAssigned(List<Visit> audits) {
        Set<Id> locIds = new Set<Id>();
        for (Visit v : audits) locIds.add(v.PlaceId);
        Map<Id, Schema.Location> locs = new Map<Id, Schema.Location>([SELECT Id, Name FROM Location WHERE Id IN :locIds]);
        for (Visit v : audits) {
            String place = locs.containsKey(v.PlaceId) ? locs.get(v.PlaceId).Name : 'a location';
            String due = v.demo_p_Due_Date__c == null ? '' : ' — due ' + v.demo_p_Due_Date__c.format();
            demo_p_Notify.bell(new Set<Id>{ v.OwnerId }, 'Audit assigned — ' + place + due, 'Count the stock at ' + place + ' and submit the audit.', v.Id);
        }
    }
}
