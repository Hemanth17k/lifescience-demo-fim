@IsTest
private class demo_p_Stage5Test {
    @TestSetup
    static void setup() {
        System.runAs(new User(Id = UserInfo.getUserId())) { demo_p_SeedService.seedUsers(); }
        demo_p_SeedService.seedData();
    }

    static User u(String alias) { return [SELECT Id FROM User WHERE Alias = :alias AND Username LIKE '%.demo_p@fimdemo-%']; }
    static Id hosp(String code) { return [SELECT Id FROM Account WHERE demo_p_Hospital_Code__c = :code].Id; }
    static Integer n = 0;

    /** As the rep: ESS at HOSP-A with the given lines {catalog, lot, serial, reason}, then submit. */
    static Id submittedEss(User rep, List<List<String>> specs) {
        Id visitId;
        System.runAs(rep) {
            visitId = demo_p_EssCreateController.createEss(hosp('HOSP-A'), new List<Id>());
            demo_p_EssService.ensureOrders(new Set<Id>{ visitId }); // demo_p_EssOrderJob's work, now (the Order comes after the create)
            Id orderId = [SELECT demo_p_Order__c FROM Visit WHERE Id = :visitId].demo_p_Order__c;
            List<OrderItem> lines = new List<OrderItem>();
            for (List<String> s : specs) {
                PricebookEntry e = [SELECT Id, UnitPrice FROM PricebookEntry WHERE Product2.demo_p_Catalog_Number__c = :s[0]
                                    AND Pricebook2Id = :Test.getStandardPricebookId()];
                n++;
                lines.add(new OrderItem(OrderId = orderId, PricebookEntryId = e.Id, Quantity = 1, UnitPrice = e.UnitPrice,
                                        demo_p_Lot_Number__c = s[1], demo_p_Serial_Number__c = s[2], demo_p_Reason__c = s[3],
                                        demo_p_Replenish__c = true, demo_p_Client_Key__c = 's5-' + n + '-' + Crypto.getRandomInteger()));
            }
            insert lines;
            update new Visit(Id = visitId, demo_p_ESS_Status__c = 'Submitted');
        }
        return visitId;
    }

    static demo_p_EssApprovalService.Decision dec(Id lineId, Boolean approve, String comment) {
        demo_p_EssApprovalService.Decision d = new demo_p_EssApprovalService.Decision();
        d.lineId = lineId; d.approve = approve; d.comment = comment;
        return d;
    }

    static String sap(Id visitId) { return [SELECT demo_p_SAP_Log__c FROM Visit WHERE Id = :visitId].demo_p_SAP_Log__c; }

    @IsTest
    static void adDecidesEachLine() {
        User tm = u('dptm'), ad = u('dpad');
        Id visitId = submittedEss(tm, new List<List<String>>{
            new List<String>{ 'DP-COIL3', null, 'SNCOIL0001', 'Evaluation - No Charge' },
            new List<String>{ 'DP-ASP6F', 'LASP2401', null, 'Opened/Unused - No Charge' } });
        Visit v = [SELECT demo_p_Approval_Lines_Pending__c, demo_p_Approver__c FROM Visit WHERE Id = :visitId];
        System.assertEquals(2, v.demo_p_Approval_Lines_Pending__c);
        System.assertEquals(ad.Id, v.demo_p_Approver__c);
        System.assertEquals(0, [SELECT COUNT() FROM ProductRequest WHERE demo_p_Visit__c = :visitId], 'no replenishment before the AD decides');

        System.runAs(tm) {
            System.assertEquals(false, demo_p_EssApprovalController.getPending(visitId).canDecide, 'the rep cannot decide');
            try {
                demo_p_EssApprovalController.decide(visitId, new List<demo_p_EssApprovalService.Decision>());
                System.assert(false, 'rep decide must fail');
            } catch (AuraHandledException e) {
                System.assert(e.getMessage().contains('approver'), e.getMessage());
            }
        }

        Test.startTest();
        System.runAs(ad) {
            demo_p_EssApprovalController.State s = demo_p_EssApprovalController.getPending(visitId);
            System.assert(s.canDecide);
            System.assertEquals(2, s.pending.size());
            Map<String, Id> byIdent = new Map<String, Id>();
            for (demo_p_EssApprovalController.Row r : s.pending) byIdent.put(r.ident, r.id);
            // two sittings
            demo_p_EssApprovalService.Result r1 = demo_p_EssApprovalController.decide(visitId, new List<demo_p_EssApprovalService.Decision>{
                dec(byIdent.get('SN SNCOIL0001'), true, null) });
            System.assertEquals(1, r1.approved);
            System.assertEquals(1, r1.stillPending);
            demo_p_EssApprovalService.Result r2 = demo_p_EssApprovalController.decide(visitId, new List<demo_p_EssApprovalService.Decision>{
                dec(byIdent.get('Lot LASP2401'), false, 'Opened but used on the patient') });
            System.assertEquals(1, r2.rejected);
            System.assertEquals(0, r2.stillPending);
        }
        Test.stopTest();

        Map<String, OrderItem> lines = new Map<String, OrderItem>();
        for (OrderItem l : [SELECT Product2.demo_p_Catalog_Number__c, demo_p_Approval_Status__c, demo_p_Approval_Comment__c, demo_p_Replenish__c
                            FROM OrderItem WHERE Order.demo_p_Visit__c = :visitId]) lines.put(l.Product2.demo_p_Catalog_Number__c, l);
        System.assertEquals('Approved', lines.get('DP-COIL3').demo_p_Approval_Status__c);
        System.assertEquals('Rejected', lines.get('DP-ASP6F').demo_p_Approval_Status__c);
        System.assertEquals(false, lines.get('DP-ASP6F').demo_p_Replenish__c);
        System.assertEquals('Opened but used on the patient', lines.get('DP-ASP6F').demo_p_Approval_Comment__c);

        List<ProductRequest> prs = [SELECT OwnerId, (SELECT Product2.demo_p_Catalog_Number__c FROM ProductRequestLineItems)
                                    FROM ProductRequest WHERE demo_p_Visit__c = :visitId];
        System.assertEquals(1, prs.size(), 'one request for the approved line');
        System.assertEquals(tm.Id, prs[0].OwnerId, 'owned by the trunk rep');
        System.assertEquals('DP-COIL3', prs[0].ProductRequestLineItems[0].Product2.demo_p_Catalog_Number__c);

        System.assertEquals(0, [SELECT demo_p_Approval_Lines_Pending__c FROM Visit WHERE Id = :visitId].demo_p_Approval_Lines_Pending__c);
        String log = sap(visitId);
        System.assert(log.contains('approved by'), log);
        System.assert(log.contains('Replenishment not requested — 1 line rejected by'), log);
        System.assert(demo_p_Notify.titles.contains('AD decided: 1 approved, 1 rejected'), String.join(demo_p_Notify.titles, ' | '));
    }

    @IsTest
    static void backOfficeMovesAndShipsReplenishment() {
        User tm = u('dptm'), bo = u('dpbo');
        Id visitId = submittedEss(tm, new List<List<String>>{ new List<String>{ 'DP-GS8F', 'LGS2403', null, 'Invoice at Best Price - Charge' } });
        ProductRequest pr = [SELECT Id, OwnerId, Status FROM ProductRequest WHERE demo_p_Visit__c = :visitId];
        System.assertEquals(tm.Id, pr.OwnerId);
        Id trunk = [SELECT Id FROM Location WHERE Name = 'TM Trunk - Tara Mendez'].Id;

        System.runAs(tm) {
            System.assertEquals(false, demo_p_EssBackOfficeController.getState(visitId).allowed);
            System.assertEquals(false, demo_p_ReplenishmentController.getState(pr.Id).allowed);
            try {
                demo_p_EssBackOfficeController.apply(visitId, 'PO_PENDING');
                System.assert(false, 'rep cannot move the ESS');
            } catch (AuraHandledException e) {
                System.assert(e.getMessage().contains('back office'), e.getMessage());
            }
        }

        Test.startTest();
        System.runAs(bo) {
            demo_p_EssBackOfficeController.State s = demo_p_EssBackOfficeController.getState(visitId);
            Set<String> values = new Set<String>();
            for (demo_p_EssBackOfficeController.Choice c : s.choices) values.add(c.value);
            System.assertEquals(new Set<String>{ 'PO_PENDING', 'DISCARD' }, values);
            System.assertEquals('PO Pending', demo_p_EssBackOfficeController.apply(visitId, 'PO_PENDING'));
            try {
                demo_p_EssBackOfficeController.apply(visitId, 'CLOSE');
                System.assert(false, 'cannot close from PO Pending');
            } catch (AuraHandledException e) {
                System.assert(e.getMessage().contains('not possible'), e.getMessage());
            }
            System.assertEquals('PO Processed', demo_p_EssBackOfficeController.apply(visitId, 'PO_PROCESSED'));
            System.assertEquals('ESS Closed', demo_p_EssBackOfficeController.apply(visitId, 'CLOSE'));

            // Ship / Receive from the ESS Back Office action (no Product Request page needed)
            demo_p_EssBackOfficeController.Request rq = demo_p_EssBackOfficeController.getState(visitId).requests[0];
            System.assertEquals(pr.Id, rq.id);
            System.assert(rq.canShip && !rq.canReceive);
            // Ship with a tracking number (My Delivery): spaces dropped, stored on the request, shown in the panel
            System.assertEquals('In Progress', demo_p_EssBackOfficeController.actOnRequest(visitId, pr.Id, 'SHIP', '7712 4409 3381'));
            rq = demo_p_EssBackOfficeController.getState(visitId).requests[0];
            System.assert(rq.canReceive);
            System.assertEquals('771244093381', rq.trackingNumber);
            System.assertEquals('Received', demo_p_EssBackOfficeController.actOnRequest(visitId, pr.Id, 'RECEIVE', null));
            System.assert(demo_p_ReplenishmentController.getState(pr.Id).allowed);
        }
        Test.stopTest();

        String log = sap(visitId);
        System.assert(log.contains('PO requested') && log.contains('PO processed (SAP confirmation)') && !log.contains('simulated') && log.contains('ESS closed'), log);
        System.assertEquals(1, [SELECT COUNT() FROM demo_p_Non_Serialized_Product__c WHERE demo_p_Location__c = :trunk AND demo_p_Lot_Number__c LIKE 'R%']);
        System.assert(demo_p_Notify.titles.contains('Replenishment received — 1 unit'), String.join(demo_p_Notify.titles, ' | '));
        ProductRequest done = [SELECT demo_p_Tracking_Number__c, demo_p_Shipped_On__c, demo_p_Delivered_On__c FROM ProductRequest WHERE Id = :pr.Id];
        System.assertEquals('771244093381', done.demo_p_Tracking_Number__c, 'Receive keeps the tracking number');
        System.assert(done.demo_p_Shipped_On__c != null && done.demo_p_Delivered_On__c != null, 'both step dates stamped');
    }

    @IsTest
    static void discardClearsPendingLines() {
        User tm = u('dptm'), bo = u('dpbo');
        Id visitId = submittedEss(tm, new List<List<String>>{ new List<String>{ 'DP-COIL3', null, 'SNCOIL0001', 'Evaluation - No Charge' } });
        System.assertEquals(1, [SELECT demo_p_Approval_Lines_Pending__c FROM Visit WHERE Id = :visitId].demo_p_Approval_Lines_Pending__c);
        Test.startTest();
        System.runAs(bo) { System.assertEquals('Discard', demo_p_EssBackOfficeController.apply(visitId, 'DISCARD')); }
        Test.stopTest();
        Visit v = [SELECT demo_p_ESS_Status__c, demo_p_Approval_Lines_Pending__c FROM Visit WHERE Id = :visitId];
        System.assertEquals(0, v.demo_p_Approval_Lines_Pending__c);
        System.assertEquals('Not Required', [SELECT demo_p_Approval_Status__c FROM OrderItem WHERE Order.demo_p_Visit__c = :visitId].demo_p_Approval_Status__c);
        System.assert(sap(visitId).contains('ESS discarded — trunk stock unchanged'), sap(visitId));
        // a discarded ESS has nothing left to decide
        System.runAs(u('dpad')) { System.assertEquals(false, demo_p_EssApprovalController.getPending(visitId).canDecide); }
    }
}
