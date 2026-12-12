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
        System.assertEquals(22, [SELECT COUNT() FROM demo_p_Non_Serialized_Product__c WHERE demo_p_Scenario__c = 'Seed']);
        System.assertEquals(5, [SELECT COUNT() FROM AccountTeamMember WHERE Account.RecordType.DeveloperName = 'demo_p_Hospital']);
        System.assertNotEquals(null, demo_p_Settings__c.getOrgDefaults().demo_p_ESS_WorkType_Id__c);
        assertValidGtins();
    }

    /** Seeded device GTINs: 14 digits, valid GS1 check digit, unique; UNKNOWN has none (the scanner matches on them). */
    static void assertValidGtins() {
        Set<String> seen = new Set<String>();
        Integer n = 0;
        for (Product2 p : [SELECT demo_p_Catalog_Number__c, demo_p_GTIN__c FROM Product2 WHERE RecordType.DeveloperName = 'demo_p_Device']) {
            if (p.demo_p_Catalog_Number__c == 'UNKNOWN') {
                System.assertEquals(null, p.demo_p_GTIN__c, 'UNKNOWN must have no GTIN');
                continue;
            }
            String g = p.demo_p_GTIN__c;
            System.assert(g != null && g.length() == 14 && g.isNumeric(), p.demo_p_Catalog_Number__c + ': GTIN must be 14 digits, got ' + g);
            System.assert(gs1CheckDigitOk(g), p.demo_p_Catalog_Number__c + ': wrong GS1 check digit in ' + g);
            System.assert(seen.add(g), 'duplicate GTIN ' + g);
            n++;
        }
        System.assertEquals(5, n);
    }

    /** GS1 mod-10: weights 3,1,3,... from the digit left of the check digit. */
    static Boolean gs1CheckDigitOk(String g) {
        Integer sum = 0, w = 3;
        for (Integer i = g.length() - 2; i >= 0; i--) {
            sum += Integer.valueOf(g.substring(i, i + 1)) * w;
            w = 4 - w;
        }
        return Math.mod(10 - Math.mod(sum, 10), 10) == Integer.valueOf(g.substring(g.length() - 1));
    }

    @IsTest
    static void checkDigitHelperRejectsOldGtins() {
        System.assert(gs1CheckDigitOk('09520123000011'));
        System.assert(gs1CheckDigitOk('000000100014'));
        System.assert(!gs1CheckDigitOk('000000100016'), 'the old seeded GTIN has a wrong check digit');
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
