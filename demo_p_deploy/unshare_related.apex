// demo_p: deletes exactly the manual Asset / Order / ServiceContract shares that share_related.apex created
// (group demo_p_Field_Offline, records of the accounts in shared_accounts.csv + the demo_p_Hospital accounts).
Set<Id> accIds = new Set<Id>{
    '001ak00004NuU63AAF',
    '001ak00004NuU5fAAF',
    '001ak00004NuTlwAAF',
    '001ak00004NuTmEAAV',
    '001ak00004NuTmGAAV',
    '001ak00004NuU5mAAF',
    '001ak00004NuU5eAAF',
    '001ak00004NuU4BAAV',
    '001ak00004NuTmBAAV',
    '001ak00004NuU4EAAV',
    '001ak00004NuTluAAF',
    '001ak00004NuU49AAF',
    '001ak00004NuTm8AAF',
    '001ak00004NuU5kAAF',
    '001ak00004NuTm5AAF',
    '001ak00004NuTm6AAF',
    '001ak00004NuU5lAAF',
    '001ak00004NuTmAAAV',
    '001ak00004NuTltAAF',
    '001ak00004NuTllAAF',
    '001ak00004NuTmHAAV',
    '001ak00004NuTm2AAF',
    '001ak00004NuTmLAAV',
    '001ak00004NuTlkAAF',
    '001ak00004NuTmNAAV',
    '001ak00004NuTmOAAV',
    '001ak00004NuTmKAAV',
    '001ak00004NuTm9AAF',
    '001ak00004NuU4lAAF',
    '001ak00004NuTm3AAF',
    '001ak00004NuU4AAAV',
    '001ak00004NuTm1AAF',
    '001ak00004NuU62AAF',
    '001ak00004NuU4jAAF',
    '001ak00004NuTlyAAF',
    '001ak00004NuU5iAAF',
    '001ak00004NuU5jAAF',
    '001ak00004NuTliAAF',
    '001ak00004NuTmCAAV',
    '001ak00004NuTlsAAF',
    '001ak00004NuTmMAAV',
    '001ak00004NuTlzAAF',
    '001ak00004NuTlrAAF',
    '001ak00004NuTmDAAV',
    '001ak00004NuTmJAAV',
    '001ak00004NuTmFAAV',
    '001ak00004NuTlvAAF',
    '001ak00004NuTm4AAF',
    '001ak00004NuTlqAAF',
    '001ak00004NuTm0AAF',
    '001ak00004NuU4DAAV'
};
for (Account a : [SELECT Id FROM Account WHERE RecordType.DeveloperName = 'demo_p_Hospital']) accIds.add(a.Id);
Id grp = [SELECT Id FROM Group WHERE DeveloperName = 'demo_p_Field_Offline' AND Type = 'Regular'].Id;

List<AssetShare> a = [SELECT Id FROM AssetShare WHERE UserOrGroupId = :grp AND RowCause = 'Manual' AND Asset.AccountId IN :accIds];
List<OrderShare> o = [SELECT Id FROM OrderShare WHERE UserOrGroupId = :grp AND RowCause = 'Manual' AND Order.AccountId IN :accIds];
List<ServiceContractShare> sc = [SELECT Id FROM ServiceContractShare WHERE UserOrGroupId = :grp AND RowCause = 'Manual' AND Parent.AccountId IN :accIds];
delete a;
delete o;
delete sc;
System.debug('demo_p related shares deleted: Asset ' + a.size() + ', Order ' + o.size() + ', ServiceContract ' + sc.size());
