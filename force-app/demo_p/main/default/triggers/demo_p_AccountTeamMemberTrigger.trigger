trigger demo_p_AccountTeamMemberTrigger on AccountTeamMember (after insert, after update, after delete) {
    if (!demo_p_Config.triggersOn()) return;
    Set<Id> accountIds = new Set<Id>();
    Set<Id> userIds = new Set<Id>();
    for (AccountTeamMember m : (Trigger.isDelete ? Trigger.old : Trigger.new)) {
        accountIds.add(m.AccountId);
        userIds.add(m.UserId);
    }
    Set<Id> hospitals = new Map<Id, Account>([SELECT Id FROM Account WHERE Id IN :accountIds AND RecordType.DeveloperName = 'demo_p_Hospital']).keySet();
    if (hospitals.isEmpty()) return;
    demo_p_InventorySharingService.recompute(demo_p_InventorySharingService.locationsForTeamChange(hospitals, userIds));
}
