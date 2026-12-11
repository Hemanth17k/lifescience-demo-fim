@IsTest
private class demo_p_Stage1Test {

    @IsTest
    static void configDefaultsWhenNoSettingsRecord() {
        System.assert(demo_p_Config.triggersOn(), 'missing settings record must mean triggers on');
        System.assertEquals(90, demo_p_Config.expiringDays());
        System.assertEquals(null, demo_p_Config.backOfficeUserId());
        System.assertEquals(null, demo_p_Config.essWorkTypeId());
        System.assertEquals(null, demo_p_Config.auditWorkTypeId());
    }

    @IsTest
    static void configReadsSettingsRecord() {
        insert new demo_p_Settings__c(SetupOwnerId = UserInfo.getOrganizationId(), demo_p_Triggers_On__c = false,
            demo_p_Expiring_Days__c = 30, demo_p_Back_Office_User__c = UserInfo.getUserId(), demo_p_ESS_WorkType_Id__c = 'not-an-id');
        System.assert(!demo_p_Config.triggersOn());
        System.assertEquals(30, demo_p_Config.expiringDays());
        System.assertEquals(UserInfo.getUserId(), demo_p_Config.backOfficeUserId());
        System.assertEquals(null, demo_p_Config.essWorkTypeId(), 'bad Id text returns null');
    }

    @IsTest
    static void recordTypeHelpers() {
        Id ess = demo_p_Config.rtId('Visit', 'demo_p_ESS');
        Id audit = demo_p_Config.rtId('Visit', 'demo_p_Audit');
        System.assertNotEquals(null, ess);
        System.assertNotEquals(null, audit);
        System.assertEquals(null, demo_p_Config.rtId('Visit', 'does_not_exist'));
        System.assert(demo_p_Config.ourRecordTypeIds(Visit.SObjectType).contains(ess));

        Visit v = new Visit();
        v.put('RecordTypeId', ess);
        System.assert(demo_p_Config.isEssVisit(v));
        System.assert(!demo_p_Config.isAuditVisit(v));
        System.assert(demo_p_Config.isOurLocation(new Schema.Location(Name = 'x', demo_p_Is_Demo__c = true)));
    }

    @IsTest
    static void guardRecordTypes() {
        Visit ours = new Visit();
        ours.put('RecordTypeId', demo_p_Config.rtId('Visit', 'demo_p_Audit'));
        Visit theirs = new Visit();
        System.assert(demo_p_OtherDemoGuard.allOurs(new List<SObject>{ ours }));
        System.assert(!demo_p_OtherDemoGuard.allOurs(new List<SObject>{ ours, theirs }), 'mixed batch keeps old behaviour');
        System.assert(!demo_p_OtherDemoGuard.allOurs(new List<SObject>()));
        System.assert(!demo_p_OtherDemoGuard.allOurs(null));
        System.assert(!demo_p_OtherDemoGuard.allOurs(new List<SObject>{ new WorkType(Name = 'x') }), 'object without our RTs');
    }

    @IsTest
    static void guardLocationsAndProductItems() {
        System.assert(demo_p_OtherDemoGuard.allOurs(new List<SObject>{ new Schema.Location(Name = 'a', demo_p_Is_Demo__c = true) }));
        System.assert(!demo_p_OtherDemoGuard.allOurs(new List<SObject>{ new Schema.Location(Name = 'b') }));

        Schema.Location loc = new Schema.Location(Name = 'demo_p test trunk', LocationType = 'TRUNK', IsInventoryLocation = true, demo_p_Is_Demo__c = true);
        insert loc;
        System.assert(demo_p_OtherDemoGuard.allOurs(new List<SObject>{ new ProductItem(LocationId = loc.Id) }));
        System.assert(demo_p_OtherDemoGuard.allOurs(new List<SObject>{ new ProductItem(LocationId = loc.Id) }), 'cached path');
        System.assert(!demo_p_OtherDemoGuard.allOurs(new List<SObject>{ new ProductItem() }), 'no location');
    }

    @IsTest
    static void bellNeverThrows() {
        demo_p_Notify.bell(null, 'x', 'y', null);
        demo_p_Notify.bell(new Set<Id>{ UserInfo.getUserId() }, 'Test bell', null, UserInfo.getUserId());
        demo_p_Notify.bell(new Set<Id>{ UserInfo.getUserId() }, 'Test bell', 'body', UserInfo.getUserId());
        System.assert(demo_p_Notify.sent >= 0);
    }
}
