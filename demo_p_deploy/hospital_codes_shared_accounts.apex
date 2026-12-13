Map<Id, String> codes = new Map<Id, String>{ '001ak00004NuU63AAF' => 'HOSP-D', '001ak00004NuTm8AAF' => 'HOSP-E', '001ak00004NuU5mAAF' => 'HOSP-F' };
List<Account> accs = [SELECT Id, Name, demo_p_Hospital_Code__c FROM Account WHERE Id IN :codes.keySet()];
for (Account a : accs) { System.assert(a.demo_p_Hospital_Code__c == null, 'already set: ' + a.Name); a.demo_p_Hospital_Code__c = codes.get(a.Id); }
update accs;
System.debug('CODES SET ' + accs.size());
