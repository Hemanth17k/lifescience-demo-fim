// demo_p rollback for 2026-12-13: delete ONLY the 12 AccountTeamMember rows inserted by team_shared_accounts.apex
// (our TM / AD / ATM / CS on Accusage, Allied Technologies, Plasmosis; listed in team_shared_accounts_rows.csv). Run: sf apex run -o Demo -f <this file>
// Our trigger ignores non-Hospital accounts, so this changes no trunk / stock sharing. The picker (cacheable) needs a refresh on the phone.
Set<Id> ids = new Set<Id>{ '01Mak00000THKUfEAP', '01Mak00000THKUgEAP', '01Mak00000THKUhEAP', '01Mak00000THKUkEAP', '01Mak00000THKUpEAP', '01Mak00000THKUmEAP', '01Mak00000THKUnEAP', '01Mak00000THKUiEAP', '01Mak00000THKUoEAP', '01Mak00000THKUjEAP', '01Mak00000THKUlEAP', '01Mak00000THKUqEAP' };
List<AccountTeamMember> rows = [SELECT Id FROM AccountTeamMember WHERE Id IN :ids];
System.debug(LoggingLevel.ERROR, 'DEMO_P_ROLLBACK found ' + rows.size() + ' of ' + ids.size());
delete rows;
System.debug(LoggingLevel.ERROR, 'DEMO_P_ROLLBACK deleted ' + rows.size());
