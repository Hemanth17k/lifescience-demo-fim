// demo_p: Read-only manual AccountShare rows for the demo accounts in shared_accounts.csv to public group demo_p_Field_Offline
// (Tara, Alex, Casey, Dana, Jordan, admin). Account OWD is Private and Contact OWD is Private, so contacts get Read too;
// Opportunity / Case None (our profiles have no object access to them). Account records themselves are not changed.
// Re-runnable: accounts that already have a manual share to the group are skipped. Undo with unshare_accounts.apex.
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
Id grp = [SELECT Id FROM Group WHERE DeveloperName = 'demo_p_Field_Offline' AND Type = 'Regular'].Id;
Set<Id> done = new Set<Id>();
for (AccountShare s : [SELECT AccountId FROM AccountShare WHERE UserOrGroupId = :grp AND RowCause = 'Manual' AND AccountId IN :accIds]) done.add(s.AccountId);
List<AccountShare> ins = new List<AccountShare>();
for (Id a : accIds) {
    if (done.contains(a)) continue;
    ins.add(new AccountShare(AccountId = a, UserOrGroupId = grp, AccountAccessLevel = 'Read',
        OpportunityAccessLevel = 'None', CaseAccessLevel = 'None', ContactAccessLevel = 'Read'));
}
insert ins;
System.debug('demo_p shares inserted: ' + ins.size() + ', already present: ' + done.size());
