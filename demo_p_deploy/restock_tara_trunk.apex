// Refill Tara's trunk to the seeded quantities (demo_p_SeedService lines ~198-214); serial rows and replenished rows -> 1.
// Only rows already in the trunk are changed; nothing is created or deleted. Safe to run again.
Map<String, Decimal> seed = new Map<String, Decimal>{ 'LASP2401' => 3, 'LMC2402' => 2, 'LGS2403' => 4, 'LGS2311' => 1, 'SNCOIL0001' => 1, 'SNTH0001' => 1 };
List<demo_p_Non_Serialized_Product__c> rows = [SELECT Id, demo_p_Lot_Number__c, demo_p_Serial_Number__c, demo_p_Quantity__c
    FROM demo_p_Non_Serialized_Product__c WHERE demo_p_Location__r.Name = 'TM Trunk - Tara Mendez' AND demo_p_Location__r.demo_p_Is_Demo__c = true];
List<demo_p_Non_Serialized_Product__c> upd = new List<demo_p_Non_Serialized_Product__c>();
for (demo_p_Non_Serialized_Product__c r : rows) {
    String k = String.isNotBlank(r.demo_p_Serial_Number__c) ? r.demo_p_Serial_Number__c : r.demo_p_Lot_Number__c;
    Decimal want = seed.containsKey(k) ? seed.get(k) : 1;
    if (r.demo_p_Quantity__c != want) { r.demo_p_Quantity__c = want; upd.add(r); }
}
update upd;
System.debug('RESTOCKED ' + upd.size() + ' of ' + rows.size() + ' rows');
