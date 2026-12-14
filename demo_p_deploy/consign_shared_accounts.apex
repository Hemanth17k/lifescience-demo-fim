// *** NOT RUN YET (2026-12-13). Needs the option (b) code (commit with demo_p_InventoryService.teamTms) live in Demo. ***
// 3 CONSIGN Locations on the shared base-demo accounts + 10 stock rows, same fields as demo_p_SeedService.seedData()
// (Location: Name, LocationType, demo_p_Is_Demo__c, demo_p_Account__c; our triggers set IsInventoryLocation, the owner = the
// account's TM team row (Tara), ProductItems, QuantityOnHand and the shares to the team rows in our roles).
// Each consignment: 1 expired row, 1 expiring within 90 days, the rest OK. Lots L<code>24nn (OK / expiring) and L<code>23nn
// (expired) with nn unique across all stock, continuing the seed's 01-14; serials SNCOIL0006+, SNTH0004+.
// Guards: kill switch on; none of the 3 exists; no lot/serial clash; every Location owned by the account's TM team row
// (otherwise the new code isn't live: everything is rolled back).
// DRY_RUN = true (default): does it all, prints the result, rolls back and fails on purpose. Set false to keep the data.
// Run: sf apex run -o Demo -f demo_p_deploy/consign_shared_accounts.apex     Rollback: unconsign_shared_accounts.apex
Boolean DRY_RUN = true;
Map<String, Id> acc = new Map<String, Id>{
    'Consignment - Accusage, Inc.'      => '001ak00004NuU63AAF',
    'Consignment - Allied Technologies' => '001ak00004NuTm8AAF',
    'Consignment - Plasmosis, Inc.'     => '001ak00004NuU5mAAF' };
// [location, catalog, lot, serial, days from today, qty]
List<List<Object>> plan = new List<List<Object>>{
    new List<Object>{ 'Consignment - Accusage, Inc.', 'DP-ASP6F', 'LASP2415', null, 300, 2 },
    new List<Object>{ 'Consignment - Accusage, Inc.', 'DP-MC021', 'LMC2416', null, 30, 2 },        // expiring
    new List<Object>{ 'Consignment - Accusage, Inc.', 'DP-COIL3', null, 'SNCOIL0006', -20, 1 },    // expired
    new List<Object>{ 'Consignment - Allied Technologies', 'DP-GS8F', 'LGS2417', null, 240, 3 },
    new List<Object>{ 'Consignment - Allied Technologies', 'DP-COIL3', null, 'SNCOIL0007', 45, 1 }, // expiring
    new List<Object>{ 'Consignment - Allied Technologies', 'DP-MC021', 'LMC2320', null, -30, 1 },   // expired
    new List<Object>{ 'Consignment - Plasmosis, Inc.', 'DP-MC021', 'LMC2418', null, 330, 2 },
    new List<Object>{ 'Consignment - Plasmosis, Inc.', 'DP-THROMB', null, 'SNTH0004', 60, 1 },     // expiring
    new List<Object>{ 'Consignment - Plasmosis, Inc.', 'DP-ASP6F', 'LASP2321', null, -25, 1 },     // expired
    new List<Object>{ 'Consignment - Plasmosis, Inc.', 'DP-GS8F', 'LGS2419', null, 200, 2 } };

if (!demo_p_Config.triggersOn()) throw new IllegalArgumentException('Stopped: kill switch is off; our triggers must run for this data.');
Integer existing = [SELECT COUNT() FROM Location WHERE demo_p_Is_Demo__c = true AND Name IN :acc.keySet()];
if (existing > 0) throw new IllegalArgumentException('Stopped: ' + existing + ' of these consignment Locations already exist.');
Set<String> lots = new Set<String>(), serials = new Set<String>();
for (List<Object> p : plan) { if (p[2] != null) lots.add((String) p[2]); if (p[3] != null) serials.add((String) p[3]); }
Integer clash = [SELECT COUNT() FROM demo_p_Non_Serialized_Product__c WHERE demo_p_Lot_Number__c IN :lots OR demo_p_Serial_Number__c IN :serials];
if (clash > 0) throw new IllegalArgumentException('Stopped: ' + clash + ' existing stock rows already use these lots/serials.');
Map<Id, Id> tmOf = new Map<Id, Id>();
for (AccountTeamMember m : [SELECT AccountId, UserId FROM AccountTeamMember WHERE AccountId IN :acc.values() AND TeamMemberRole = 'TM'
                            AND User.IsActive = true ORDER BY CreatedDate, Id]) {
    if (!tmOf.containsKey(m.AccountId)) tmOf.put(m.AccountId, m.UserId);
}
if (tmOf.size() != acc.size()) throw new IllegalArgumentException('Stopped: ' + (acc.size() - tmOf.size()) + ' account(s) have no active TM team row.');
Map<String, Id> prod = new Map<String, Id>();
for (Product2 p : [SELECT Id, demo_p_Catalog_Number__c FROM Product2 WHERE RecordType.DeveloperName = 'demo_p_Device']) prod.put(p.demo_p_Catalog_Number__c, p.Id);

Savepoint sp = Database.setSavepoint();
Map<String, Schema.Location> locs = new Map<String, Schema.Location>();
for (String n : acc.keySet()) locs.put(n, new Schema.Location(Name = n, LocationType = 'CONSIGN', demo_p_Is_Demo__c = true, demo_p_Account__c = acc.get(n)));
insert locs.values();
Set<Id> locIds = new Map<Id, Schema.Location>(locs.values()).keySet();
for (Schema.Location l : [SELECT Id, Name, OwnerId, Owner.Name, demo_p_Account__c FROM Location WHERE Id IN :locIds]) {
    if (l.OwnerId != tmOf.get(l.demo_p_Account__c)) {
        Database.rollback(sp);
        throw new IllegalArgumentException('Stopped and rolled back: ' + l.Name + ' is owned by ' + l.Owner.Name + ', not the TM team row. Is the option (b) code deployed?');
    }
}
Date t = Date.today();
List<demo_p_Non_Serialized_Product__c> rows = new List<demo_p_Non_Serialized_Product__c>();
for (List<Object> p : plan) {
    rows.add(new demo_p_Non_Serialized_Product__c(demo_p_Location__c = locs.get((String) p[0]).Id, demo_p_Product__c = prod.get((String) p[1]),
        demo_p_Lot_Number__c = (String) p[2], demo_p_Serial_Number__c = (String) p[3], demo_p_Expiration_Date__c = t.addDays((Integer) p[4]),
        demo_p_Quantity__c = (Integer) p[5], demo_p_Scenario__c = demo_p_SeedService.SEED));
}
insert rows;
for (Schema.Location l : [SELECT Id, Name, Owner.Name, IsInventoryLocation FROM Location WHERE Id IN :locIds]) {
    System.debug(LoggingLevel.ERROR, 'LOC ' + l.Id + ' ' + l.Name + ' owner=' + l.Owner.Name + ' inv=' + l.IsInventoryLocation
        + ' readers=' + [SELECT COUNT() FROM LocationShare WHERE ParentId = :l.Id AND RowCause = 'Manual']);
}
for (ProductItem pi : [SELECT Id, Location.Name, Product2.demo_p_Catalog_Number__c, QuantityOnHand, Owner.Name FROM ProductItem WHERE LocationId IN :locIds]) {
    System.debug(LoggingLevel.ERROR, 'PI ' + pi.Id + ' ' + pi.Location.Name + ' ' + pi.Product2.demo_p_Catalog_Number__c + ' qoh=' + pi.QuantityOnHand + ' owner=' + pi.Owner.Name);
}
for (demo_p_Non_Serialized_Product__c r : [SELECT Id, demo_p_Location__r.Name, demo_p_Product__r.demo_p_Catalog_Number__c, demo_p_Lot_Number__c, demo_p_Serial_Number__c,
        demo_p_Expiration_Date__c, demo_p_Quantity__c, demo_p_Product_Item__c, Owner.Name FROM demo_p_Non_Serialized_Product__c WHERE Id IN :rows]) {
    System.debug(LoggingLevel.ERROR, 'ROW ' + r.Id + ' ' + r.demo_p_Location__r.Name + ' ' + r.demo_p_Product__r.demo_p_Catalog_Number__c + ' '
        + r.demo_p_Lot_Number__c + '/' + r.demo_p_Serial_Number__c + ' exp=' + r.demo_p_Expiration_Date__c + ' qty=' + r.demo_p_Quantity__c
        + ' pi=' + r.demo_p_Product_Item__c + ' owner=' + r.Owner.Name);
}
// visibility under the new logic: per-user read access (Tara owner, Dana AD, Alex ATM, Casey CS, Jordan Back Office) + rule shares
Map<String, Id> who = new Map<String, Id>();
for (User x : [SELECT Id, Alias FROM User WHERE Alias IN ('dptm', 'dpatm', 'dpcs', 'dpad', 'dpbo') AND Username LIKE '%.demo_p@%']) who.put(x.Alias, x.Id);
Set<Id> piIds = new Map<Id, ProductItem>([SELECT Id FROM ProductItem WHERE LocationId IN :locIds]).keySet();
List<Id> probe = new List<Id>(locIds);
probe.addAll(new List<Id>(piIds));
for (demo_p_Non_Serialized_Product__c r : rows) probe.add(r.Id);
for (String a : new List<String>{ 'dptm', 'dpad', 'dpatm', 'dpcs', 'dpbo' }) {
    Integer lr = 0, pr = 0, sr = 0;
    for (UserRecordAccess x : [SELECT RecordId, HasReadAccess FROM UserRecordAccess WHERE UserId = :who.get(a) AND RecordId IN :probe]) {
        if (!x.HasReadAccess) continue;
        if (locIds.contains(x.RecordId)) lr++; else if (piIds.contains(x.RecordId)) pr++; else sr++;
    }
    System.debug(LoggingLevel.ERROR, 'ACCESS ' + a + ' locations=' + lr + '/' + locIds.size() + ' productItems=' + pr + '/' + piIds.size() + ' stock=' + sr + '/' + rows.size());
}
for (LocationShare s : [SELECT Parent.Name, UserOrGroupId, RowCause, AccessLevel FROM LocationShare WHERE ParentId IN :locIds AND RowCause NOT IN ('Owner', 'Manual')]) {
    System.debug(LoggingLevel.ERROR, 'RULESHARE ' + s.Parent.Name + ' -> ' + s.UserOrGroupId + ' ' + s.RowCause + ' ' + s.AccessLevel);
}
if (DRY_RUN) {
    Database.rollback(sp);
    System.assert(false, 'DRY RUN: everything above was rolled back. Set DRY_RUN = false to keep it.');
}
