// Rollback for consign_shared_accounts.apex (NOT RUN YET as of 2026-12-13: the consignments wait for the option (b) code release).
// Deletes the 3 CONSIGN Locations on the shared base-demo accounts and everything under them: stock rows, then ProductItems,
// then the Locations (sequence proven in a rolled-back dry run). Also removes any demo_p Audit Visits placed there.
// Our triggers recompute shares; nothing else is touched.
Set<Id> accts = new Set<Id>{ '001ak00004NuU63AAF', '001ak00004NuTm8AAF', '001ak00004NuU5mAAF' }; // Accusage, Allied Technologies, Plasmosis
Set<String> names = new Set<String>{ 'Consignment - Accusage, Inc.', 'Consignment - Allied Technologies', 'Consignment - Plasmosis, Inc.' };
Map<Id, Schema.Location> locs = new Map<Id, Schema.Location>([SELECT Id, Name FROM Location
    WHERE demo_p_Is_Demo__c = true AND LocationType = 'CONSIGN' AND demo_p_Account__c IN :accts AND Name IN :names]);
if (locs.isEmpty()) System.debug(LoggingLevel.ERROR, 'Nothing to delete.');
List<Visit> audits = [SELECT Id FROM Visit WHERE PlaceId IN :locs.keySet() AND RecordType.DeveloperName = 'demo_p_Audit'];
List<demo_p_Non_Serialized_Product__c> rows = [SELECT Id FROM demo_p_Non_Serialized_Product__c WHERE demo_p_Location__c IN :locs.keySet()];
List<ProductItem> pis = [SELECT Id FROM ProductItem WHERE LocationId IN :locs.keySet()];
delete audits;
delete rows;
delete pis;
delete locs.values();
System.debug(LoggingLevel.ERROR, 'Deleted ' + audits.size() + ' audits, ' + rows.size() + ' stock rows, ' + pis.size() + ' ProductItems, ' + locs.size() + ' Locations: ' + locs.keySet());
