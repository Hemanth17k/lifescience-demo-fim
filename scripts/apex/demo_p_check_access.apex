// demo_p: read-only check of who can see which hospital / trunk / consignment (Stage 2 + 3 acceptance).
Map<String, Id> users = new Map<String, Id>();
for (User u : [SELECT Id, Alias FROM User WHERE Username LIKE '%.demo_p@fimdemo-%']) users.put(u.Alias, u.Id);
Map<Id, String> recs = new Map<Id, String>();
for (Account a : [SELECT Id, demo_p_Hospital_Code__c FROM Account WHERE RecordType.DeveloperName = 'demo_p_Hospital']) recs.put(a.Id, a.demo_p_Hospital_Code__c);
for (Schema.Location l : [SELECT Id, Name FROM Location WHERE demo_p_Is_Demo__c = true]) recs.put(l.Id, l.Name.substringBefore(' - ').replace('Consignment', 'CONSIGN') + (l.Name.startsWith('Consignment') ? '-' + l.Name.substringAfter(' - ').left(4) : ''));
List<String> lines = new List<String>();
for (String alias : new List<String>{ 'dptm', 'dpatm', 'dpcs', 'dpad', 'dpbo' }) {
    List<String> canRead = new List<String>(), canEdit = new List<String>();
    for (UserRecordAccess a : [SELECT RecordId, HasReadAccess, HasEditAccess FROM UserRecordAccess WHERE UserId = :users.get(alias) AND RecordId IN :recs.keySet()]) {
        if (a.HasEditAccess) canEdit.add(recs.get(a.RecordId)); else if (a.HasReadAccess) canRead.add(recs.get(a.RecordId));
    }
    canRead.sort(); canEdit.sort();
    lines.add(alias + ' | edit: ' + String.join(canEdit, ', ') + ' | read-only: ' + String.join(canRead, ', '));
}
for (ProductItem pi : [SELECT Location.Name, Product2.Name, QuantityOnHand, Owner.Alias FROM ProductItem WHERE Location.demo_p_Is_Demo__c = true ORDER BY Location.Name]) {
    lines.add('PI ' + pi.Location.Name + ' / ' + pi.Product2.Name + ' = ' + pi.QuantityOnHand + ' (owner ' + pi.Owner.Alias + ')');
}
Map<String, Integer> bands = new Map<String, Integer>();
for (demo_p_Non_Serialized_Product__c r : [SELECT demo_p_Expiry_Band__c FROM demo_p_Non_Serialized_Product__c]) bands.put(r.demo_p_Expiry_Band__c, (bands.containsKey(r.demo_p_Expiry_Band__c) ? bands.get(r.demo_p_Expiry_Band__c) : 0) + 1);
lines.add('stock rows by band: ' + bands);
System.debug(LoggingLevel.ERROR, 'DEMO_P_CHECK\n' + String.join(lines, '\n'));
