trigger PopulateVisitAmount on Visit (after update) {
    // demo_p FIM demo guard: skip batches made only of demo_p records (see Docs/demo_p_Build/00_Overview.md §3.1)
    if (demo_p_OtherDemoGuard.allOurs(Trigger.new)) return;


    Set<String> recalcStatuses = new Set<String>{
        'RPO Received - Criteria Met',
        'RPO Received - Criteria Not Met',
        'Purchase Order/Complete'
    };

    Set<Id> visitIds = new Set<Id>();

    for (Visit v : Trigger.new) {
        Visit oldVisit = Trigger.oldMap.get(v.Id);

        Boolean isQualifyingStatus = recalcStatuses.contains(v.Surgical_Status__c);
        Boolean isSurgicalEvent = v.VisitTypeName__c == 'Surgical Event';
        Boolean somethingRelevantChanged =
            v.Surgical_Status__c != oldVisit.Surgical_Status__c
            || v.Amount_Ordered__c != oldVisit.Amount_Ordered__c
            || v.Amount_Invoiced__c != oldVisit.Amount_Invoiced__c;

        if (isQualifyingStatus && isSurgicalEvent && somethingRelevantChanged) {
            visitIds.add(v.Id);
        }
    }

    if (!visitIds.isEmpty()) {
        VisitAmountRollupHandler.recalculateForVisitIds(visitIds);
    }
}