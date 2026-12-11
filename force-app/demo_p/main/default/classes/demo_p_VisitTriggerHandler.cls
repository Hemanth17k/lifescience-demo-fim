/**
 * demo_p lightweight FIM demo: Visit trigger router. Only our record types (ESS, Audit) are touched;
 * other demos' Visits leave before any query.
 */
public without sharing class demo_p_VisitTriggerHandler {
    public static void run() {
        List<Visit> ess = new List<Visit>(), audits = new List<Visit>();
        for (Visit v : (List<Visit>) Trigger.new) {
            if (demo_p_Config.isEssVisit(v)) ess.add(v);
            else if (demo_p_Config.isAuditVisit(v)) audits.add(v);
        }
        if (ess.isEmpty() && audits.isEmpty()) return;
        Map<Id, Visit> olds = (Map<Id, Visit>) Trigger.oldMap;

        if (!ess.isEmpty()) {
            if (Trigger.isBefore && Trigger.isInsert) demo_p_EssService.beforeInsert(ess);
            if (Trigger.isBefore && Trigger.isUpdate) demo_p_EssLock.checkVisits(ess, olds);
            if (Trigger.isAfter && Trigger.isInsert) demo_p_EssService.createOrders(ess);
            if (Trigger.isAfter && Trigger.isUpdate) {
                Set<Id> submitted = new Set<Id>();
                for (Visit v : ess) {
                    Visit o = olds.get(v.Id);
                    if (v.demo_p_ESS_Status__c == 'Submitted' && demo_p_EssService.OPEN.contains(o.demo_p_ESS_Status__c)) submitted.add(v.Id);
                }
                if (!submitted.isEmpty()) demo_p_EssSubmitService.submit(submitted);
            }
        }
        if (!audits.isEmpty()) demo_p_AuditHooks.run(audits, olds);
    }
}
