List<Account> accs = [SELECT Id FROM Account WHERE Id IN ('001ak00004NuU63AAF','001ak00004NuTm8AAF','001ak00004NuU5mAAF')];
for (Account a : accs) a.demo_p_Hospital_Code__c = null;
update accs;
