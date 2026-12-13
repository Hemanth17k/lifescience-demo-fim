trigger demo_p_AccountTeamMemberTrigger on AccountTeamMember (after insert, after update, after delete) {
    if (!demo_p_Config.triggersOn()) return;
    Set<Id> accountIds = new Set<Id>();
    Set<Id> userIds = new Set<Id>();
    Set<Id> ourRoleAccounts = new Set<Id>(); // a row in our roles (before or after): may change a non-Hospital account's consignment readers
    for (AccountTeamMember m : (Trigger.isDelete ? Trigger.old : Trigger.new)) {
        accountIds.add(m.AccountId);
        userIds.add(m.UserId);
        AccountTeamMember old = Trigger.isUpdate ? Trigger.oldMap.get(m.Id) : null;
        if (demo_p_InventoryService.TEAM_ROLES.contains(m.TeamMemberRole)
            || (old != null && demo_p_InventoryService.TEAM_ROLES.contains(old.TeamMemberRole))) ourRoleAccounts.add(m.AccountId);
    }
    Set<Id> hospitals = new Map<Id, Account>([SELECT Id FROM Account WHERE Id IN :accountIds AND RecordType.DeveloperName = 'demo_p_Hospital']).keySet();
    Set<Id> recompute = new Set<Id>();
    // Hospital accounts: their CONSIGN and the trunks of everyone on the team
    if (!hospitals.isEmpty()) recompute.addAll(demo_p_InventorySharingService.locationsForTeamChange(hospitals, userIds));
    // non-Hospital accounts with our team rows (shared base-demo accounts): their CONSIGN only, never trunks
    ourRoleAccounts.removeAll(hospitals);
    recompute.addAll(demo_p_InventorySharingService.consignmentsAt(ourRoleAccounts));
    demo_p_InventorySharingService.recompute(recompute);
}
