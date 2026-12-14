// demo_p rollback: restore the standard Account.Type on the 3 shared base-demo accounts
// to the values they had before 2026-12-13 (set to 'Hospital' by type_shared_accounts.apex).
// Touches Type only. Run: sf apex run -o Demo -f demo_p_deploy/untype_shared_accounts.apex
Map<Id, String> oldType = new Map<Id, String>{
    '001ak00004NuU63AAF' => 'Mid-Market',  // Accusage, Inc.
    '001ak00004NuTm8AAF' => 'Enterprise',  // Allied Technologies
    '001ak00004NuU5mAAF' => 'Mid-Market'   // Plasmosis, Inc.
};
List<Account> upd = new List<Account>();
for (Id i : oldType.keySet()) upd.add(new Account(Id = i, Type = oldType.get(i)));
update upd;
for (Account a : [SELECT Id, Name, Type FROM Account WHERE Id IN :oldType.keySet()]) System.debug(LoggingLevel.ERROR, 'restored ' + a.Name + ' -> ' + a.Type);
