@IsTest
private class demo_p_InventoryTest {

    static User makeUser(String alias, Id profileId) {
        String u = alias + '.' + String.valueOf(Crypto.getRandomInteger()).replace('-', '') + '@demo-p-test.invalid';
        return new User(Alias = alias, Username = u, Email = u, LastName = alias, ProfileId = profileId,
            TimeZoneSidKey = 'America/Los_Angeles', LocaleSidKey = 'en_US', EmailEncodingKey = 'UTF-8', LanguageLocaleKey = 'en_US');
    }

    @TestSetup
    static void setup() {
        Id stdProfile = [SELECT Id FROM Profile WHERE Name = 'Standard User' LIMIT 1].Id;
        User tm = makeUser('dptm', stdProfile), atm = makeUser('dpatm', stdProfile), cs = makeUser('dpcs', stdProfile);
        System.runAs(new User(Id = UserInfo.getUserId())) {
            insert new List<User>{ tm, atm, cs };
            // real reps get demo_p_Base (needs the Industries Visit licence for Visit access)
            Id psl = [SELECT Id FROM PermissionSetLicense WHERE DeveloperName = 'IndustriesVisitPsl' LIMIT 1].Id;
            Id base = [SELECT Id FROM PermissionSet WHERE Name = 'demo_p_Base' LIMIT 1].Id;
            List<PermissionSetLicenseAssign> lic = new List<PermissionSetLicenseAssign>();
            List<PermissionSetAssignment> psa = new List<PermissionSetAssignment>();
            for (User u : new List<User>{ tm, atm, cs }) {
                lic.add(new PermissionSetLicenseAssign(AssigneeId = u.Id, PermissionSetLicenseId = psl));
                psa.add(new PermissionSetAssignment(AssigneeId = u.Id, PermissionSetId = base));
            }
            insert lic;
            insert psa;
        }
        Id hospitalRt = demo_p_Config.rtId('Account', 'demo_p_Hospital');
        Account a = new Account(Name = 'demo_p Test Hospital A', OwnerId = tm.Id);
        Account b = new Account(Name = 'demo_p Test Hospital B', OwnerId = tm.Id);
        a.put('RecordTypeId', hospitalRt);
        b.put('RecordTypeId', hospitalRt);
        insert new List<Account>{ a, b };
        insert new List<AccountTeamMember>{
            new AccountTeamMember(AccountId = a.Id, UserId = cs.Id, TeamMemberRole = 'CS', AccountAccessLevel = 'Read', OpportunityAccessLevel = 'None', CaseAccessLevel = 'None'),
            new AccountTeamMember(AccountId = b.Id, UserId = atm.Id, TeamMemberRole = 'ATM', AccountAccessLevel = 'Read', OpportunityAccessLevel = 'None', CaseAccessLevel = 'None')
        };
        List<Schema.Location> locs = new List<Schema.Location>{
            new Schema.Location(Name = 'demo_p TM trunk', LocationType = 'TRUNK', demo_p_Is_Demo__c = true, demo_p_Rep__c = tm.Id),
            new Schema.Location(Name = 'demo_p ATM trunk', LocationType = 'TRUNK', demo_p_Is_Demo__c = true, demo_p_Rep__c = atm.Id),
            new Schema.Location(Name = 'demo_p CS trunk', LocationType = 'TRUNK', demo_p_Is_Demo__c = true, demo_p_Rep__c = cs.Id),
            new Schema.Location(Name = 'demo_p A consignment', LocationType = 'CONSIGN', demo_p_Is_Demo__c = true, demo_p_Account__c = a.Id),
            new Schema.Location(Name = 'demo_p B consignment', LocationType = 'CONSIGN', demo_p_Is_Demo__c = true, demo_p_Account__c = b.Id)
        };
        insert locs;
        Product2 p = new Product2(Name = 'demo_p Test Catheter', IsActive = true, demo_p_Catalog_Number__c = 'DP-TEST-1');
        p.put('RecordTypeId', demo_p_Config.rtId('Product2', 'demo_p_Device'));
        insert p;
        List<demo_p_Non_Serialized_Product__c> rows = new List<demo_p_Non_Serialized_Product__c>();
        for (Schema.Location l : locs) {
            rows.add(new demo_p_Non_Serialized_Product__c(demo_p_Location__c = l.Id, demo_p_Product__c = p.Id, demo_p_Lot_Number__c = 'L1', demo_p_Quantity__c = 2, demo_p_Expiration_Date__c = Date.today().addDays(200)));
        }
        rows.add(new demo_p_Non_Serialized_Product__c(demo_p_Location__c = locs[0].Id, demo_p_Product__c = p.Id, demo_p_Lot_Number__c = 'L2', demo_p_Quantity__c = 1, demo_p_Expiration_Date__c = Date.today().addDays(-1)));
        insert rows;
    }

    static Map<String, Id> users() {
        Map<String, Id> m = new Map<String, Id>();
        for (User u : [SELECT Id, Alias FROM User WHERE Alias IN ('dptm', 'dpatm', 'dpcs') AND Username LIKE '%@demo-p-test.invalid']) m.put(u.Alias, u.Id);
        return m;
    }
    static Map<String, Schema.Location> locations() {
        Map<String, Schema.Location> m = new Map<String, Schema.Location>();
        for (Schema.Location l : [SELECT Id, Name, OwnerId, IsInventoryLocation FROM Location WHERE Name LIKE 'demo_p %']) m.put(l.Name, l);
        return m;
    }
    static Set<Id> readers(Id locationId) {
        Set<Id> s = new Set<Id>();
        for (LocationShare x : [SELECT UserOrGroupId FROM LocationShare WHERE ParentId = :locationId AND RowCause = 'Manual']) s.add(x.UserOrGroupId);
        return s;
    }

    @IsTest
    static void ownershipAndQuantities() {
        Map<String, Id> u = users();
        Map<String, Schema.Location> l = locations();
        System.assertEquals(u.get('dptm'), l.get('demo_p TM trunk').OwnerId);
        System.assertEquals(u.get('dpatm'), l.get('demo_p ATM trunk').OwnerId);
        System.assertEquals(u.get('dptm'), l.get('demo_p A consignment').OwnerId, 'consignment follows hospital owner');
        System.assert(l.get('demo_p CS trunk').IsInventoryLocation);

        ProductItem pi = [SELECT Id, OwnerId, QuantityOnHand FROM ProductItem WHERE LocationId = :l.get('demo_p TM trunk').Id];
        System.assertEquals(3, pi.QuantityOnHand);
        System.assertEquals(u.get('dptm'), pi.OwnerId);

        demo_p_Non_Serialized_Product__c row = [SELECT Id, OwnerId FROM demo_p_Non_Serialized_Product__c WHERE demo_p_Location__c = :l.get('demo_p CS trunk').Id];
        System.assertEquals(u.get('dpcs'), row.OwnerId);
        Test.startTest();
        row.demo_p_Quantity__c = 0;
        update row;
        Test.stopTest();
        System.assertEquals(0, [SELECT QuantityOnHand FROM ProductItem WHERE LocationId = :l.get('demo_p CS trunk').Id].QuantityOnHand);
        delete [SELECT Id FROM demo_p_Non_Serialized_Product__c WHERE demo_p_Location__c = :l.get('demo_p TM trunk').Id AND demo_p_Lot_Number__c = 'L2'];
        System.assertEquals(2, [SELECT QuantityOnHand FROM ProductItem WHERE LocationId = :l.get('demo_p TM trunk').Id].QuantityOnHand);
    }

    @IsTest
    static void sharingFollowsAccountTeams() {
        Map<String, Id> u = users();
        Map<String, Schema.Location> l = locations();
        Set<Id> tmTrunk = readers(l.get('demo_p TM trunk').Id);
        System.assert(tmTrunk.contains(u.get('dpatm')) && tmTrunk.contains(u.get('dpcs')), 'TM trunk visible to ATM (B) and CS (A)');
        Set<Id> atmTrunk = readers(l.get('demo_p ATM trunk').Id);
        System.assert(atmTrunk.contains(u.get('dptm')));
        System.assert(!atmTrunk.contains(u.get('dpcs')), 'ATM and CS share no hospital');
        System.assert(readers(l.get('demo_p A consignment').Id).contains(u.get('dpcs')));
        System.assert(!readers(l.get('demo_p A consignment').Id).contains(u.get('dpatm')));
        System.assert(![SELECT Id FROM demo_p_Non_Serialized_Product__Share WHERE UserOrGroupId = :u.get('dpcs') AND RowCause = 'Manual'].isEmpty());

        Test.startTest();
        delete [SELECT Id FROM AccountTeamMember WHERE UserId = :u.get('dpatm')];
        Test.stopTest();
        System.assert(!readers(l.get('demo_p TM trunk').Id).contains(u.get('dpatm')), 'ATM loses TM trunk');
        System.assert(!readers(l.get('demo_p ATM trunk').Id).contains(u.get('dptm')), 'TM loses ATM trunk');
        System.assert(!readers(l.get('demo_p B consignment').Id).contains(u.get('dpatm')), 'ATM loses B stock');
    }

    @IsTest
    static void trunkRepChangeMovesOwnership() {
        Map<String, Id> u = users();
        Schema.Location trunk = locations().get('demo_p CS trunk');
        Test.startTest();
        trunk.demo_p_Rep__c = u.get('dpatm');
        update trunk;
        Test.stopTest();
        System.assertEquals(u.get('dpatm'), [SELECT OwnerId FROM Location WHERE Id = :trunk.Id].OwnerId);
        System.assertEquals(u.get('dpatm'), [SELECT OwnerId FROM demo_p_Non_Serialized_Product__c WHERE demo_p_Location__c = :trunk.Id].OwnerId);
        System.assertEquals(u.get('dpatm'), [SELECT OwnerId FROM ProductItem WHERE LocationId = :trunk.Id].OwnerId);
    }

    @IsTest
    static void controllerReturnsTrunksAndHospitals() {
        Test.startTest();
        demo_p_InventoryController.Result trunks = demo_p_InventoryController.getTrunks();
        demo_p_InventoryController.Result hospitals = demo_p_InventoryController.getHospitals();
        Test.stopTest();
        System.assertEquals(3, trunks.places.size());
        System.assertNotEquals(null, trunks.servedAt);
        Integer expired = 0;
        for (demo_p_InventoryController.Place p : trunks.places) expired += p.expired;
        System.assertEquals(1, expired);
        System.assertEquals(2, hospitals.places.size());
        System.assertEquals('Expired', demo_p_InventoryController.band(Date.today().addDays(-1), Date.today(), 90));
        System.assertEquals('Expiring', demo_p_InventoryController.band(Date.today().addDays(30), Date.today(), 90));
        System.assertEquals('OK', demo_p_InventoryController.band(Date.today().addDays(200), Date.today(), 90));
        System.assertEquals('OK', demo_p_InventoryController.band(null, Date.today(), 90));
    }

    // ---------- non-Hospital accounts with our team rows (the shared base-demo accounts, 2026-12-13) ----------

    /** A business record type like the shared base-demo accounts' (the admin's default Account RT can be a person-account RT). */
    static Id businessRt() {
        Map<String, Schema.RecordTypeInfo> rts = Schema.SObjectType.Account.getRecordTypeInfosByDeveloperName();
        for (String n : new List<String>{ 'SDO_Account_Simple', 'Business_Account', 'StandardAccount' }) {
            if (rts.containsKey(n) && rts.get(n).isActive() && rts.get(n).isAvailable()) return rts.get(n).getRecordTypeId();
        }
        return null;
    }
    static AccountTeamMember team(Id accountId, Id userId, String role) {
        return new AccountTeamMember(AccountId = accountId, UserId = userId, TeamMemberRole = role, AccountAccessLevel = 'Read',
            OpportunityAccessLevel = 'None', CaseAccessLevel = 'None');
    }
    /** Non-Hospital account owned by the running admin (stands in for another demo's user); team rows first, then the Location. */
    static Account sharedAccount(String name) {
        Account a = new Account(Name = name);
        Id rt = businessRt();
        if (rt != null) a.put('RecordTypeId', rt);
        insert a;
        return [SELECT Id, OwnerId, RecordType.DeveloperName FROM Account WHERE Id = :a.Id];
    }
    /** Shared account X with team TM / ATM / CS and a consignment holding one expired row. ATM and CS share no Hospital account. */
    static Schema.Location teamAccountConsignment(Map<String, Id> u) {
        Account x = sharedAccount('demo_p Test Shared Account');
        insert new List<AccountTeamMember>{ team(x.Id, u.get('dptm'), 'TM'), team(x.Id, u.get('dpatm'), 'ATM'), team(x.Id, u.get('dpcs'), 'CS') };
        Schema.Location c = new Schema.Location(Name = 'demo_p X consignment', LocationType = 'CONSIGN', demo_p_Is_Demo__c = true, demo_p_Account__c = x.Id);
        insert c;
        insert new demo_p_Non_Serialized_Product__c(demo_p_Location__c = c.Id, demo_p_Product__c = [SELECT Id FROM Product2 WHERE demo_p_Catalog_Number__c = 'DP-TEST-1'].Id,
            demo_p_Lot_Number__c = 'LX1', demo_p_Quantity__c = 2, demo_p_Expiration_Date__c = Date.today().addDays(-3));
        return c;
    }

    @IsTest
    static void teamAccountConsignmentOwnedByTmAndSharedWithTeam() {
        Map<String, Id> u = users();
        Test.startTest();
        Schema.Location c = teamAccountConsignment(u);
        Test.stopTest();
        Account x = [SELECT OwnerId, RecordType.DeveloperName FROM Account WHERE Name = 'demo_p Test Shared Account'];
        System.assert(x.RecordType == null || x.RecordType.DeveloperName != 'demo_p_Hospital', 'not a Hospital RT account');
        System.assertNotEquals(u.get('dptm'), x.OwnerId, 'the account belongs to a non-demo user');

        // owner: the TM team member, and the children follow
        System.assertEquals(u.get('dptm'), [SELECT OwnerId FROM Location WHERE Id = :c.Id].OwnerId, 'consignment owned by the TM team member');
        ProductItem pi = [SELECT Id, OwnerId, QuantityOnHand FROM ProductItem WHERE LocationId = :c.Id];
        System.assertEquals(u.get('dptm'), pi.OwnerId);
        System.assertEquals(2, pi.QuantityOnHand);
        demo_p_Non_Serialized_Product__c row = [SELECT Id, OwnerId FROM demo_p_Non_Serialized_Product__c WHERE demo_p_Location__c = :c.Id];
        System.assertEquals(u.get('dptm'), row.OwnerId);

        // shared Read with the team (not the owner, not the account's owner)
        Set<Id> r = readers(c.Id);
        System.assert(r.contains(u.get('dpatm')) && r.contains(u.get('dpcs')), 'team reads the consignment');
        System.assert(!r.contains(u.get('dptm')) && !r.contains(x.OwnerId), 'no share for the owner or the account owner');
        System.assertEquals(2, [SELECT COUNT() FROM ProductItemShare WHERE ParentId = :pi.Id AND RowCause = 'Manual']);
        System.assertEquals(2, [SELECT COUNT() FROM demo_p_Non_Serialized_Product__Share WHERE ParentId = :row.Id AND RowCause = 'Manual']);

        // trunks are never shared through a non-Hospital account: ATM and CS are both on X but share no Hospital account
        Map<String, Schema.Location> l = locations();
        demo_p_InventorySharingService.recompute(new Set<Id>{ l.get('demo_p ATM trunk').Id, l.get('demo_p CS trunk').Id });
        System.assert(!readers(l.get('demo_p ATM trunk').Id).contains(u.get('dpcs')), 'CS does not get the ATM trunk through X');
        System.assert(!readers(l.get('demo_p CS trunk').Id).contains(u.get('dpatm')), 'ATM does not get the CS trunk through X');
    }

    @IsTest
    static void removingAtmFromTeamAccountRemovesConsignmentAccess() {
        Map<String, Id> u = users();
        Schema.Location c = teamAccountConsignment(u);
        Id hospitalB = locations().get('demo_p B consignment').Id; // ATM is on Hospital B's team
        System.assert(readers(c.Id).contains(u.get('dpatm')));
        Test.startTest();
        delete [SELECT Id FROM AccountTeamMember WHERE UserId = :u.get('dpatm') AND Account.Name = 'demo_p Test Shared Account'];
        Test.stopTest();
        System.assert(!readers(c.Id).contains(u.get('dpatm')), 'ATM loses the shared account consignment');
        System.assertEquals(0, [SELECT COUNT() FROM demo_p_Non_Serialized_Product__Share WHERE UserOrGroupId = :u.get('dpatm')
                                AND Parent.demo_p_Location__c = :c.Id AND RowCause = 'Manual'], 'and its stock');
        System.assert(readers(c.Id).contains(u.get('dpcs')), 'CS keeps it');
        System.assert(readers(hospitalB).contains(u.get('dpatm')), 'Hospital B access unchanged');
        System.assertEquals(u.get('dptm'), [SELECT OwnerId FROM Location WHERE Id = :c.Id].OwnerId, 'owner unchanged');
    }

    @IsTest
    static void teamAccountWithoutTmKeepsAccountOwner() {
        Map<String, Id> u = users();
        Account y = sharedAccount('demo_p Test No-TM Account');
        insert team(y.Id, u.get('dpatm'), 'ATM');
        Schema.Location c = new Schema.Location(Name = 'demo_p Y consignment', LocationType = 'CONSIGN', demo_p_Is_Demo__c = true, demo_p_Account__c = y.Id);
        Test.startTest();
        insert c;
        Test.stopTest();
        System.assertEquals(y.OwnerId, [SELECT OwnerId FROM Location WHERE Id = :c.Id].OwnerId, 'no TM team row: the account owner, as before');
        System.assert(readers(c.Id).contains(u.get('dpatm')), 'still shared with the team');
    }

    @IsTest
    static void hospitalTabListsTeamAccountConsignment() {
        Map<String, Id> u = users();
        teamAccountConsignment(u);
        demo_p_InventoryController.Result res;
        System.runAs(new User(Id = u.get('dpcs'))) {
            Test.startTest();
            res = demo_p_InventoryController.getHospitals();
            Test.stopTest();
        }
        Map<String, demo_p_InventoryController.Place> byAccount = new Map<String, demo_p_InventoryController.Place>();
        for (demo_p_InventoryController.Place p : res.places) byAccount.put(p.accountName, p);
        System.assert(byAccount.containsKey('demo_p Test Shared Account'), 'the shared account is listed: ' + byAccount.keySet());
        System.assertEquals(1, byAccount.get('demo_p Test Shared Account').rows.size());
        System.assertEquals(2, byAccount.get('demo_p Test Shared Account').expired);
        System.assert(byAccount.containsKey('demo_p Test Hospital A'), 'CS still sees Hospital A');
    }

    @IsTest
    static void switchOffSkipsOurTriggers() {
        insert new demo_p_Settings__c(SetupOwnerId = UserInfo.getOrganizationId(), demo_p_Triggers_On__c = false);
        Schema.Location l = new Schema.Location(Name = 'demo_p switched off', LocationType = 'TRUNK', demo_p_Is_Demo__c = true, demo_p_Rep__c = users().get('dpcs'));
        insert l;
        System.assertEquals(UserInfo.getUserId(), [SELECT OwnerId FROM Location WHERE Id = :l.Id].OwnerId, 'no owner logic when switched off');
    }
}
