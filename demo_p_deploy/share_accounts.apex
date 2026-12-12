// demo_p: Read-only manual AccountShare rows for the demo accounts in shared_accounts.csv to public group demo_p_Field_Offline
// (Tara, Alex, Casey, Dana, Jordan, admin). Account, Contact, Opportunity and Case OWDs are Private, so the share grants Read on
// the account plus its Contacts, Opportunities (and their Quotes) and Cases; Entitlements / AccountContactRelations follow the account.
// Object/field access comes from perm set demo_p_Account_Read ("demo_p FIM CRM Read"). Account records themselves are not changed.
// Re-runnable: missing shares are inserted, existing manual shares to the group with other levels are updated. Undo with unshare_accounts.apex.
// Assets / Orders / Service Contracts of these accounts are shared separately by share_related.apex.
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
Map<Id, AccountShare> existing = new Map<Id, AccountShare>();
for (AccountShare s : [SELECT Id, AccountId, AccountAccessLevel, OpportunityAccessLevel, CaseAccessLevel, ContactAccessLevel
                       FROM AccountShare WHERE UserOrGroupId = :grp AND RowCause = 'Manual' AND AccountId IN :accIds]) existing.put(s.AccountId, s);
List<AccountShare> ins = new List<AccountShare>();
List<AccountShare> upd = new List<AccountShare>();
for (Id a : accIds) {
    AccountShare s = existing.get(a);
    if (s == null) {
        ins.add(new AccountShare(AccountId = a, UserOrGroupId = grp, AccountAccessLevel = 'Read',
            OpportunityAccessLevel = 'Read', CaseAccessLevel = 'Read', ContactAccessLevel = 'Read'));
    } else if (s.AccountAccessLevel != 'Read' || s.OpportunityAccessLevel != 'Read' || s.CaseAccessLevel != 'Read' || s.ContactAccessLevel != 'Read') {
        upd.add(new AccountShare(Id = s.Id, AccountAccessLevel = 'Read',
            OpportunityAccessLevel = 'Read', CaseAccessLevel = 'Read', ContactAccessLevel = 'Read'));
    }
}
insert ins;
update upd;
System.debug('demo_p shares inserted: ' + ins.size() + ', updated: ' + upd.size() + ', already correct: ' + (existing.size() - upd.size()));
