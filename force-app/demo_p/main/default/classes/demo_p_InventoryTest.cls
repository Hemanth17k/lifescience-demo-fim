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

    @IsTest
    static void switchOffSkipsOurTriggers() {
        insert new demo_p_Settings__c(SetupOwnerId = UserInfo.getOrganizationId(), demo_p_Triggers_On__c = false);
        Schema.Location l = new Schema.Location(Name = 'demo_p switched off', LocationType = 'TRUNK', demo_p_Is_Demo__c = true, demo_p_Rep__c = users().get('dpcs'));
        insert l;
        System.assertEquals(UserInfo.getUserId(), [SELECT OwnerId FROM Location WHERE Id = :l.Id].OwnerId, 'no owner logic when switched off');
    }
}
