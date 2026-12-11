@IsTest
private class demo_p_SeedServiceTest {
    @IsTest
    static void seedTwiceMakesNoDuplicates() {
        System.runAs(new User(Id = UserInfo.getUserId())) {
            demo_p_SeedService.seedUsers();
            demo_p_SeedService.seedUsers();
        }
        System.assertEquals(5, [SELECT COUNT() FROM User WHERE Username LIKE '%.demo_p@fimdemo-%']);
        Test.startTest();
        demo_p_SeedService.seedData();
        demo_p_SeedService.seedData();
        Test.stopTest();
        System.assertEquals(3, [SELECT COUNT() FROM Account WHERE RecordType.DeveloperName = 'demo_p_Hospital']);
        System.assertEquals(6, [SELECT COUNT() FROM Location WHERE demo_p_Is_Demo__c = true]);
        System.assertEquals(15, [SELECT COUNT() FROM demo_p_Non_Serialized_Product__c WHERE demo_p_Scenario__c = 'Seed']);
        System.assertEquals(5, [SELECT COUNT() FROM AccountTeamMember WHERE Account.RecordType.DeveloperName = 'demo_p_Hospital']);
        System.assertNotEquals(null, demo_p_Settings__c.getOrgDefaults().demo_p_ESS_WorkType_Id__c);
    }

    @IsTest
    static void dataNeedsUsersFirst() {
        // users are not test-isolated: once the real seed has run, the guard can't fire
        if ([SELECT COUNT() FROM User WHERE Username LIKE '%.demo_p@fimdemo-%'] > 0) return;
        try {
            demo_p_SeedService.seedData();
            System.assert(false, 'expected SeedException');
        } catch (demo_p_SeedService.SeedException e) {
            System.assert(e.getMessage().contains('seedUsers'));
        }
    }
}
