// demo_p 2026-12-13: our 4 field/AD users on the account teams of 3 shared base-demo accounts (12 rows), so the New ESS picker lists them.
// Access levels are copied from Lakeside Medical Center's team row. All-or-none; stops if any of our users is already on these teams.
Set<Id> accts = new Set<Id>{ '001ak00004NuU63AAF', '001ak00004NuTm8AAF', '001ak00004NuU5mAAF' }; // Accusage, Allied Technologies, Plasmosis
Map<Id, String> roleByUser = new Map<Id, String>{
    '005ak00000qSYFJAA4' => 'TM',   // Tara Mendez
    '005ak00000qSYFMAA4' => 'AD',   // Dana Adler
    '005ak00000qSYFKAA4' => 'ATM',  // Alex Turner
    '005ak00000qSYFLAA4' => 'CS' }; // Casey Shah
Integer existing = [SELECT COUNT() FROM AccountTeamMember WHERE AccountId IN :accts AND UserId IN :roleByUser.keySet()];
if (existing > 0) throw new IllegalArgumentException('Stopped: ' + existing + ' team rows already exist for our users on these accounts.');
AccountTeamMember src = [SELECT AccountAccessLevel, OpportunityAccessLevel, CaseAccessLevel, ContactAccessLevel FROM AccountTeamMember
                         WHERE Account.Name = 'Lakeside Medical Center' AND Account.RecordType.DeveloperName = 'demo_p_Hospital' AND TeamMemberRole = 'ATM' LIMIT 1];
List<AccountTeamMember> rows = new List<AccountTeamMember>();
for (Id a : accts) {
    for (Id u : roleByUser.keySet()) {
        rows.add(new AccountTeamMember(AccountId = a, UserId = u, TeamMemberRole = roleByUser.get(u),
            AccountAccessLevel = src.AccountAccessLevel, OpportunityAccessLevel = src.OpportunityAccessLevel,
            CaseAccessLevel = src.CaseAccessLevel, ContactAccessLevel = src.ContactAccessLevel));
    }
}
insert rows; // all or none
List<String> ids = new List<String>();
for (AccountTeamMember r : rows) ids.add(r.Id);
System.debug(LoggingLevel.ERROR, 'DEMO_P_TEAM_IDS=' + String.join(ids, ','));
System.debug(LoggingLevel.ERROR, 'DEMO_P_TEAM_COUNT=' + rows.size());
