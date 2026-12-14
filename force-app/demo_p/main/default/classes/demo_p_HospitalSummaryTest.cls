@IsTest
private class demo_p_HospitalSummaryTest {
    @TestSetup
    static void setup() {
        System.runAs(new User(Id = UserInfo.getUserId())) { demo_p_SeedService.seedUsers(); }
        demo_p_SeedService.seedData();
    }

    static User u(String alias) { return [SELECT Id FROM User WHERE Alias = :alias AND Username LIKE '%.demo_p@fimdemo-%']; }
    static Id hosp(String code) { return [SELECT Id FROM Account WHERE demo_p_Hospital_Code__c = :code].Id; }
    static Id loc(String name) { return [SELECT Id FROM Location WHERE Name = :name].Id; }

    @IsTest
    static void tilesForOwnerAndSharing() {
        User tm = u('dptm'), atm = u('dpatm');
        Id northgate = hosp('HOSP-A');
        Id consign = loc('Consignment - Northgate General');

        // an overdue audit swept to No Scan Submitted (the last result), then a new open audit
        Id late = demo_p_AuditService.create(consign, Date.today().addDays(-2), null, null);
        demo_p_AuditService.sweepOverdue();
        Id open = demo_p_AuditService.create(consign, Date.today().addDays(5), null, null);

        Id essId, submittedId;
        System.runAs(tm) {
            essId = demo_p_EssCreateController.createEss(northgate, new List<Id>());
            submittedId = demo_p_EssCreateController.createEss(northgate, new List<Id>());
            demo_p_EssService.ensureOrders(new Set<Id>{ essId, submittedId }); // demo_p_EssOrderJob's work, now (the Order comes after the create)
        }
        // a submitted ESS: one line from the TM's own trunk
        Id orderId = [SELECT demo_p_Order__c FROM Visit WHERE Id = :submittedId].demo_p_Order__c;
        PricebookEntry e = [SELECT Id, UnitPrice FROM PricebookEntry WHERE Product2.demo_p_Catalog_Number__c = 'DP-ASP6F' AND Pricebook2Id = :Test.getStandardPricebookId()];
        System.runAs(tm) {
            insert new OrderItem(OrderId = orderId, PricebookEntryId = e.Id, Quantity = 1, UnitPrice = e.UnitPrice, demo_p_Lot_Number__c = 'LASP2401',
                                 demo_p_Reason__c = 'Invoice at Best Price - Charge', demo_p_Replenish__c = true,
                                 demo_p_Client_Key__c = 'hs-' + Crypto.getRandomInteger());
        }
        Test.startTest();
        System.runAs(tm) { update new Visit(Id = submittedId, demo_p_ESS_Status__c = 'Submitted'); }
        Test.stopTest();

        demo_p_HospitalSummaryController.Summary s;
        System.runAs(tm) { s = demo_p_HospitalSummaryController.getSummary(northgate); }
        System.assertEquals(1, s.openEss, 'only the New ESS is open');
        System.assertEquals(1, s.essSubmittedThisMonth);
        System.assertEquals(4, s.unitsOnHand, 'Northgate consignment: 2 + 1 + 1 expired');
        System.assertEquals(1, s.expiredUnits);
        System.assertEquals(1, s.openAudits);
        System.assertEquals(late, s.lastAuditId);
        System.assertEquals('No Scan Submitted', s.lastAuditStatus);
        System.assertEquals(Date.today().addDays(-2), s.lastAuditDate);
        System.assertNotEquals(null, s.servedAt);
        System.assertNotEquals(null, open);
        System.assertNotEquals(null, essId);

        // the ATM is not on Northgate's team and owns none of its visits: sees no visits there
        demo_p_HospitalSummaryController.Summary other;
        System.runAs(atm) { other = demo_p_HospitalSummaryController.getSummary(northgate); }
        System.assertEquals(0, other.openEss);
        System.assertEquals(0, other.essSubmittedThisMonth);
        System.assertEquals(0, other.openAudits);
        System.assertEquals(null, other.lastAuditId);
    }

    @IsTest
    static void emptyWithoutAccount() {
        demo_p_HospitalSummaryController.Summary s = demo_p_HospitalSummaryController.getSummary(null);
        System.assertEquals(0, s.openEss);
        System.assertEquals(0, s.unitsOnHand);
        System.assertEquals(null, s.lastAuditStatus);
        // a hospital with nothing going on
        s = demo_p_HospitalSummaryController.getSummary(hosp('HOSP-C'));
        System.assertEquals(0, s.openEss + s.openAudits + s.essSubmittedThisMonth);
        System.assertEquals(3, s.unitsOnHand, 'Maple Ridge: 2 in date + 1 expired');
        System.assertEquals(1, s.expiredUnits);
    }
}
