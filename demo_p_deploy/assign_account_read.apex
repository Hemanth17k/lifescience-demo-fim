// demo_p: assign demo_p_Account_Read ("demo_p FIM CRM Read": read-only Account/Contact/Opportunity/Quote/Order/Contract/Case/Asset/Entitlement/ServiceContract) to the 5 demo_p users.
// Idempotent: skips users that already have the assignment.
// Run: sf apex run -o Demo -f demo_p_deploy/assign_account_read.apex
Set<String> usernames = new Set<String>();
for (String a : new List<String>{ 'dptm', 'dpatm', 'dpcs', 'dpad', 'dpbo' }) {
    usernames.add(a + '.demo_p@fimdemo-00dak00001w3zbd.com');
}
PermissionSet ps = [SELECT Id FROM PermissionSet WHERE Name = 'demo_p_Account_Read' LIMIT 1];
Map<Id, User> users = new Map<Id, User>([SELECT Id, Username FROM User WHERE Username IN :usernames]);
System.debug('demo_p users found: ' + users.size());

Set<Id> already = new Set<Id>();
for (PermissionSetAssignment psa : [SELECT AssigneeId FROM PermissionSetAssignment
                                    WHERE PermissionSetId = :ps.Id AND AssigneeId IN :users.keySet()]) {
    already.add(psa.AssigneeId);
}

List<PermissionSetAssignment> toInsert = new List<PermissionSetAssignment>();
for (User u : users.values()) {
    if (already.contains(u.Id)) {
        System.debug('SKIP (already assigned): ' + u.Username);
    } else {
        toInsert.add(new PermissionSetAssignment(AssigneeId = u.Id, PermissionSetId = ps.Id));
    }
}

List<Database.SaveResult> results = Database.insert(toInsert, false);
for (Integer i = 0; i < results.size(); i++) {
    String who = users.get(toInsert[i].AssigneeId).Username;
    if (results[i].isSuccess()) {
        System.debug('ASSIGNED: ' + who);
    } else {
        System.debug('FAILED: ' + who + ' -> ' + results[i].getErrors()[0].getMessage());
    }
}
