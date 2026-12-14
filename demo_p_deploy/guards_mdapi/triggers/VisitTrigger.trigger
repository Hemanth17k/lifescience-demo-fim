trigger VisitTrigger on Visit (before insert, before update, after insert, after update) {
    // demo_p FIM demo guard: skip batches made only of demo_p records (see Docs/demo_p_Build/00_Overview.md §3.1)
    if (demo_p_OtherDemoGuard.allOurs(Trigger.new)) return;

 	
    //if queueable apex makes an insert/update, do not trigger Visit business logic   
    if (System.isQueueable() || System.isBatch()) {
        return;
    } 
    
    List<Visit> filteredSurgicalEventVisits = VisitTriggerUtil.filterVisits(Trigger.New);
    Boolean bypassContractDiscrepancyCheck = VisitTriggerUtil.isBypassedForFlow();


    // BEFORE CONTEXT
    if(Trigger.IsBefore ) {                  

        if(Trigger.isUpdate){
            updateStatus_field_handler.updateDate(Trigger.New);

            //Post RPO Submission: run logic to set Total Implant Count on Surgical Event Visits And check Disposable Only
            Erpo_VisitTriggerHandler.setImplantCountAndDisposableOnVisits(filteredSurgicalEventVisits);
        }           
        ProcedureBeforeSaveHandler.populateProcedureName(filteredSurgicalEventVisits, Trigger.oldMap); 
    }

    // AFTER CONTEXT
    if(Trigger.isAfter && (Trigger.isInsert || Trigger.isUpdate)) {
        
        //insert or update Visit access business logic
        List<VisitShare> visitShares = new List<VisitShare>();
        for(Visit visit : trigger.new) {
            if(Trigger.isUpdate) {
                Visit oldVisit = trigger.oldMap.get(visit.Id);
                VisitAccess.updateVisitAccess(oldVisit, visit, 'edit');                
            }
            if(Trigger.isInsert) {
                VisitAccess.insertVisitAccess(visit, visit.VisitorId, 'edit');                
            }
        }
        
        List<Visit> visitsToProcess = new List<Visit>();
        Set<Id> visitIdsToProcess = new Set<Id>();
        
        //handler cycle count after insert logic
        if(Trigger.isInsert) {
            cycle_count_controller_optimized.handleAfterInsertLogic(Trigger.new);
            //visitsToProcess.addAll(Trigger.new);
            for (Visit v : Trigger.new) {
                visitIdsToProcess.add(v.Id);
            }
        }               

        if(Trigger.isUpdate) {

            //update cycle count status based on Visit update
            updateStatus_field_handler.updateStatus(Trigger.New);

            //remove Field Auditor access when their cycle count Visit is cancelled
            FieldAuditorSharingService.onVisitsUpdated(Trigger.New, Trigger.OldMap);

            //Post Mobile RPO Submission: for Surgical Event Visits, fire logic to generate PDF and attach it to Visit
            Erpo_RPOSubmissionController.sendRPOSubmittedEmailsWithPDF(filteredSurgicalEventVisits, Trigger.OldMap);
            
            // National Accounts Contract Validation
            for (Visit newVisit : Trigger.new) {
                Visit oldVisit = Trigger.oldMap.get(newVisit.Id);

                if (
                    newVisit.Surgical_Status__c != oldVisit.Surgical_Status__c ||
                    newVisit.Hospital__c != oldVisit.Hospital__c
                ) {
                    Boolean isPendingToFulfilled = oldVisit.Surgical_Status__c == 'Scheduled - Pending Fulfillment' &&
        										   newVisit.Surgical_Status__c == 'Scheduled - Fulfilled';
                    
                    if (!isPendingToFulfilled) {
                        visitIdsToProcess.add(newVisit.Id);
                    }
                }
            }
        }                                                                  

        if(!filteredSurgicalEventVisits.isEmpty()) {           
            
            if(Trigger.isInsert) {
                System.enqueueJob(new Erpo_VisitTriggerQueueable(filteredSurgicalEventVisits, String.valueOf(Trigger.OperationType), Trigger.OldMap, bypassContractDiscrepancyCheck));    
            } else if (Trigger.isUpdate) {
                //introducing a 2 min delay in firing the Queueable for Visit first surgery re-calculation and all subsequent processes
                System.enqueueJob(new Erpo_VisitTriggerQueueable(filteredSurgicalEventVisits, String.valueOf(Trigger.OperationType), Trigger.OldMap, bypassContractDiscrepancyCheck), 2);
            }
        }
        
         if (!visitIdsToProcess.isEmpty()) {
            // 1 min delay
            System.enqueueJob(new ProcedurePricingDiscrepancyQueueable(visitIdsToProcess),1);
        }
    }            
}