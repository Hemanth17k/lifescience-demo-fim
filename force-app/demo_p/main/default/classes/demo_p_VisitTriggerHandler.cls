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
            if (Trigger.isBefore && Trigger.isUpdate) {
                demo_p_EssLock.checkVisits(ess, olds);
                demo_p_EssService.requireOrderOnSubmit(ess, olds);
                demo_p_EssPdfJob.clearSignatureOnReopen(ess, olds); // reopened: the old signature doesn't carry over
            }
            if (Trigger.isAfter && Trigger.isInsert) {
                // the Order is made right after this request (2026-12-13): saving it runs three managed packages' Order triggers
                Set<Id> ids = new Set<Id>();
                for (Visit v : ess) ids.add(v.Id);
                demo_p_EssOrderJob.enqueue(ids);
            }
            if (Trigger.isAfter && Trigger.isUpdate) {
                Set<Id> submitted = new Set<Id>();
                for (Visit v : ess) {
                    Visit o = olds.get(v.Id);
                    if (v.demo_p_ESS_Status__c == 'Submitted' && demo_p_EssService.OPEN.contains(o.demo_p_ESS_Status__c)) submitted.add(v.Id);
                }
                if (!submitted.isEmpty()) demo_p_EssSubmitService.submit(submitted);
                demo_p_EssPdfJob.deleteSignaturesOnReopen(ess, olds);
            }
        }
        if (!audits.isEmpty()) demo_p_AuditHooks.run(audits, olds);
    }
}
