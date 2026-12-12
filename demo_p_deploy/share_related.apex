// demo_p: Read-only manual shares to public group demo_p_Field_Offline (Tara, Alex, Casey, Dana, Jordan, admin) for the
// Assets, Orders and Service Contracts of the accounts in shared_accounts.csv plus the 3 demo_p_Hospital accounts.
// These objects have their own Private OWD (not controlled by the account share). Records themselves (owner, fields) are not changed.
// Entitlement / Quote / AccountContactRelation are Controlled by Parent; Opportunity / Case / Contact come via share_accounts.apex.
// Contract is Private but has no ContractShare object, so it cannot be manually shared here.
// Re-runnable: records that already have a manual share to the group are skipped. Undo with unshare_related.apex.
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

Set<Id> have = new Set<Id>();
for (AssetShare s : [SELECT AssetId FROM AssetShare WHERE UserOrGroupId = :grp AND RowCause = 'Manual' AND Asset.AccountId IN :accIds]) have.add(s.AssetId);
for (OrderShare s : [SELECT OrderId FROM OrderShare WHERE UserOrGroupId = :grp AND RowCause = 'Manual' AND Order.AccountId IN :accIds]) have.add(s.OrderId);
for (ServiceContractShare s : [SELECT ParentId FROM ServiceContractShare WHERE UserOrGroupId = :grp AND RowCause = 'Manual' AND Parent.AccountId IN :accIds]) have.add(s.ParentId);

List<AssetShare> assetShares = new List<AssetShare>();
for (Asset r : [SELECT Id FROM Asset WHERE AccountId IN :accIds])
    if (!have.contains(r.Id)) assetShares.add(new AssetShare(AssetId = r.Id, UserOrGroupId = grp, AssetAccessLevel = 'Read', RowCause = 'Manual'));
List<OrderShare> orderShares = new List<OrderShare>();
for (Order r : [SELECT Id FROM Order WHERE AccountId IN :accIds])
    if (!have.contains(r.Id)) orderShares.add(new OrderShare(OrderId = r.Id, UserOrGroupId = grp, OrderAccessLevel = 'Read', RowCause = 'Manual'));
List<ServiceContractShare> scShares = new List<ServiceContractShare>();
for (ServiceContract r : [SELECT Id FROM ServiceContract WHERE AccountId IN :accIds])
    if (!have.contains(r.Id)) scShares.add(new ServiceContractShare(ParentId = r.Id, UserOrGroupId = grp, AccessLevel = 'Read', RowCause = 'Manual'));
insert assetShares;
insert orderShares;
insert scShares;
System.debug('demo_p related shares inserted: Asset ' + assetShares.size() + ', Order ' + orderShares.size() + ', ServiceContract ' + scShares.size() + ', already present: ' + have.size());
