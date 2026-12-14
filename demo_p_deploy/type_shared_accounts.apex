// demo_p 2026-12-13: set the standard Account.Type to 'Hospital' on the 3 shared base-demo accounts
// (record type SDO_Account_Simple, owned by non-demo users). Touches Type only: no owner / record type change.
// Old values: Accusage Mid-Market, Allied Enterprise, Plasmosis Mid-Market. Rollback: untype_shared_accounts.apex
// Run: sf apex run -o Demo -f demo_p_deploy/type_shared_accounts.apex
Set<Id> ids = new Set<Id>{
    '001ak00004NuU63AAF',  // Accusage, Inc.
    '001ak00004NuTm8AAF',  // Allied Technologies
    '001ak00004NuU5mAAF'   // Plasmosis, Inc.
};
List<Account> upd = new List<Account>();
for (Id i : ids) upd.add(new Account(Id = i, Type = 'Hospital'));
update upd;
for (Account a : [SELECT Id, Name, Type, OwnerId, RecordType.DeveloperName FROM Account WHERE Id IN :ids]) {
    System.debug(LoggingLevel.ERROR, 'TYPE ' + a.Id + ' ' + a.Name + ' -> ' + a.Type + ' (owner ' + a.OwnerId + ', RT ' + a.RecordType.DeveloperName + ')');
}
