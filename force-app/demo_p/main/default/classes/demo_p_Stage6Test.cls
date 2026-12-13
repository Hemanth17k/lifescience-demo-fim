@IsTest
private class demo_p_Stage6Test {
    @TestSetup
    static void setup() {
        System.runAs(new User(Id = UserInfo.getUserId())) { demo_p_SeedService.seedUsers(); }
        demo_p_SeedService.seedData();
    }

    static User u(String alias) { return [SELECT Id FROM User WHERE Alias = :alias AND Username LIKE '%.demo_p@fimdemo-%']; }
    static Id loc(String name) { return [SELECT Id FROM Location WHERE Name = :name].Id; }
    static Id prod(String catalog) { return [SELECT Id FROM Product2 WHERE demo_p_Catalog_Number__c = :catalog].Id; }
    static Integer n = 0;

    static demo_p_Scan_Line__c scan(Id visitId, String catalog, String lot, String serial, Integer qty) {
        n++;
        return new demo_p_Scan_Line__c(demo_p_Visit__c = visitId, demo_p_Product__c = catalog == null ? null : prod(catalog),
            demo_p_Lot_Number__c = lot, demo_p_Serial_Number__c = serial, demo_p_Quantity__c = qty, demo_p_Capture_Method__c = 'Scanner',
            demo_p_Client_Key__c = 's6-' + n + '-' + Crypto.getRandomInteger());
    }
    static Visit audit(Id visitId) {
        return [SELECT demo_p_Audit_Status__c, demo_p_First_Scan_On__c, demo_p_Submitted_On__c, demo_p_Audit_Type__c, OwnerId, VisitorId, AccountId
                FROM Visit WHERE Id = :visitId];
    }
    static Map<String, demo_p_AuditTallyController.Row> byIdent(demo_p_AuditTallyController.Tally t) {
        Map<String, demo_p_AuditTallyController.Row> m = new Map<String, demo_p_AuditTallyController.Row>();
        for (demo_p_AuditTallyController.Row r : t.rows) m.put(r.ident, r);
        return m;
    }
    static Boolean fails(SObject rec, String op) {
        try {
            if (op == 'insert') insert rec; else if (op == 'delete') delete rec; else update rec;
            return false;
        } catch (DmlException e) {
            return true;
        }
    }

    @IsTest
    static void consignmentAuditDiscrepancyThenRecon() {
        User tm = u('dptm'), bo = u('dpbo');
        Id hospA = loc('Consignment - Northgate General');
        Id visitId;
        System.runAs(bo) {
            demo_p_AuditCreateController.Defaults d = demo_p_AuditCreateController.getDefaults(hospA);
            System.assert(d.allowed && d.auditable);
            System.assertEquals(tm.Id, d.assigneeId, 'hospital consignment is owned by the hospital TM');
            visitId = demo_p_AuditCreateController.create(hospA, Date.today().addDays(3), null);
        }
        Visit a = audit(visitId);
        System.assertEquals('New', a.demo_p_Audit_Status__c);
        System.assertEquals('Consignment', a.demo_p_Audit_Type__c);
        System.assertEquals(tm.Id, a.OwnerId);
        System.assertEquals(tm.Id, a.VisitorId, 'Visitor defaults to the assignee, not the back office creator');
        System.assertNotEquals(null, a.AccountId);
        System.assert(String.join(demo_p_Notify.titles, '|').contains('Audit assigned — Consignment - Northgate General'), demo_p_Notify.titles);

        System.runAs(tm) {
            demo_p_AuditController.Scope s = demo_p_AuditController.getAuditScope(visitId);
            System.assert(s.isAssignee && s.isOpen);
            System.assertEquals(3, s.expected.size());
            System.assertEquals(demo_p_Config.expiringDays(), s.expiringDays, 'Expiry tab window comes with the primed scope');
            demo_p_Scan_Line__c first = scan(visitId, 'DP-COIL3', null, 'SNCOIL0003', 1);
            insert first;
            System.assertEquals('In Progress', audit(visitId).demo_p_Audit_Status__c);
            System.assertNotEquals(null, audit(visitId).demo_p_First_Scan_On__c);
            insert new List<demo_p_Scan_Line__c>{ scan(visitId, 'DP-ASP6F', 'LASP2408', null, 1), scan(visitId, 'DP-GS8F', 'LGS9999', null, 1), scan(visitId, 'DP-MC021', 'LMC2313', null, 1) };
            // the same offline draft sent twice is refused
            demo_p_Scan_Line__c dup = scan(visitId, 'DP-GS8F', 'LGS9999', null, 1);
            dup.demo_p_Client_Key__c = first.demo_p_Client_Key__c;
            System.assert(fails(dup, 'insert'));
            System.assertEquals(4, demo_p_AuditController.getScans(visitId).size());
            // reps can't finish an audit themselves
            System.assert(fails(new Visit(Id = visitId, demo_p_Audit_Status__c = 'Completed'), 'update'));
            update new Visit(Id = visitId, demo_p_Audit_Status__c = 'Submitted');
        }
        a = audit(visitId);
        System.assertEquals('Discrepancy', a.demo_p_Audit_Status__c);
        System.assertNotEquals(null, a.demo_p_Submitted_On__c);
        System.assert(String.join(demo_p_Notify.titles, '|').contains('Audit result — Discrepancy (2 items)'), demo_p_Notify.titles);

        demo_p_AuditTallyController.Tally t;
        System.runAs(tm) {
            t = demo_p_AuditTallyController.getTally(visitId);
            System.assertEquals(4, t.rows.size());
            System.assert(!t.canEdit);
            System.assert(fails(scan(visitId, 'DP-MC021', 'LMC1', null, 1), 'insert'), 'no scans after submit');
            System.assert(fails(new demo_p_Scan_Line__c(Id = t.rows[0].id, demo_p_Recon__c = 5), 'update'), 'tally rows are office-only');
            try {
                demo_p_AuditTallyController.saveAndRun(visitId, null);
                System.assert(false, 'rep must not run');
            } catch (AuraHandledException e) {
                System.assert(e.getMessage().contains('Only the office'), e.getMessage());
            }
        }
        Map<String, demo_p_AuditTallyController.Row> rows = byIdent(t);
        System.assertEquals(0, rows.get('SN SNCOIL0003').diff);
        System.assertEquals(-1, rows.get('Lot LASP2408').diff);
        System.assertEquals(2, rows.get('Lot LASP2408').expected);
        System.assertEquals(1, rows.get('Lot LGS9999').diff);

        System.runAs(bo) {
            demo_p_AuditTallyController.ReconChange c1 = new demo_p_AuditTallyController.ReconChange();
            c1.id = rows.get('Lot LASP2408').id; c1.recon = 1;
            demo_p_AuditTallyController.ReconChange c2 = new demo_p_AuditTallyController.ReconChange();
            c2.id = rows.get('Lot LGS9999').id; c2.recon = -1;
            demo_p_AuditTallyController.Tally after = demo_p_AuditTallyController.saveAndRun(visitId, new List<demo_p_AuditTallyController.ReconChange>{ c1, c2 });
            System.assertEquals('Completed', after.status);
            System.assertEquals(0, after.offCount);
            System.assert(after.canEdit);
        }
        System.assert(String.join(demo_p_Notify.titles, '|').contains('Audit result — Completed'), demo_p_Notify.titles);
        // an audit never changes stock
        System.assertEquals(2, [SELECT demo_p_Quantity__c FROM demo_p_Non_Serialized_Product__c WHERE demo_p_Lot_Number__c = 'LASP2408'].demo_p_Quantity__c);
    }

    /** An ESS line on the TM's own ESS at A (the 2026-12-13 client sends no demo_p_Stock__c). */
    static OrderItem essLine(Id orderId, String catalog, String lot, String serial, Id stockOwner) {
        PricebookEntry e = [SELECT Id, UnitPrice FROM PricebookEntry WHERE Product2.demo_p_Catalog_Number__c = :catalog AND Pricebook2Id = :Test.getStandardPricebookId()];
        n++;
        return new OrderItem(OrderId = orderId, PricebookEntryId = e.Id, Quantity = 1, UnitPrice = e.UnitPrice, demo_p_Lot_Number__c = lot, demo_p_Serial_Number__c = serial,
                             demo_p_Stock_Owner__c = stockOwner, demo_p_Replenish__c = false, demo_p_Client_Key__c = 's6-ess-' + n + '-' + Crypto.getRandomInteger());
    }
    static Id openEssAtA() {
        Id essId = demo_p_EssCreateController.createEss([SELECT Id FROM Account WHERE demo_p_Hospital_Code__c = 'HOSP-A'].Id, new List<Id>());
        demo_p_EssService.ensureOrders(new Set<Id>{ essId }); // demo_p_EssOrderJob's work, now (the Order comes after the create)
        return essId;
    }
    static demo_p_Scan_Line__c tallyRow(Id visitId, String lot, String serial) {
        return [SELECT demo_p_Scanned__c, demo_p_Expected__c, demo_p_Accounted__c, demo_p_Diff__c FROM demo_p_Scan_Line__c
                WHERE demo_p_Visit__c = :visitId AND demo_p_Row_Type__c = 'Tally' AND demo_p_Lot_Number__c = :lot AND demo_p_Serial_Number__c = :serial];
    }

    /**
     * Before 2026-12-13 an ESS submit took the unit (quantity -1) and linked the stock row; lines like that keep their link and
     * Accounted still explains them: the coil is counted, then used on an ESS before the audit is submitted (old submit simulated).
     */
    @IsTest
    static void trunkAuditAccountsForOldEssUse() {
        User tm = u('dptm');
        Id trunk = loc('TM Trunk - Tara Mendez');
        Id visitId = demo_p_AuditService.create(trunk, null, null, null);
        System.assertEquals(tm.Id, audit(visitId).OwnerId);
        System.assertEquals(tm.Id, audit(visitId).VisitorId);
        System.assertEquals('Trunk', audit(visitId).demo_p_Audit_Type__c);
        demo_p_Non_Serialized_Product__c coil = [SELECT Id FROM demo_p_Non_Serialized_Product__c WHERE demo_p_Serial_Number__c = 'SNCOIL0001'];
        OrderItem used;
        System.runAs(tm) {
            insert new List<demo_p_Scan_Line__c>{
                scan(visitId, 'DP-ASP6F', 'LASP2401', null, 3), scan(visitId, 'DP-MC021', 'LMC2402', null, 2),
                scan(visitId, 'DP-COIL3', null, 'SNCOIL0001', 1), scan(visitId, 'DP-THROMB', null, 'SNTH0001', 1),
                scan(visitId, 'DP-GS8F', 'LGS2403', null, 4), scan(visitId, 'DP-GS8F', 'LGS2311', null, 1) };
            Id essId = openEssAtA();
            used = essLine([SELECT demo_p_Order__c FROM Visit WHERE Id = :essId].demo_p_Order__c, 'DP-COIL3', null, 'SNCOIL0001', tm.Id);
            insert used;
            update new Visit(Id = essId, demo_p_ESS_Status__c = 'Submitted');
        }
        System.assertEquals(1, [SELECT demo_p_Quantity__c FROM demo_p_Non_Serialized_Product__c WHERE Id = :coil.Id].demo_p_Quantity__c, 'the submit took nothing');
        // what the submit did before 2026-12-13: take the unit and link the row
        update new demo_p_Non_Serialized_Product__c(Id = coil.Id, demo_p_Quantity__c = 0);
        demo_p_EssLock.withBypass(new List<OrderItem>{ new OrderItem(Id = used.Id, demo_p_Stock__c = coil.Id) });
        // the audit submit in its own limits: the setup above (ESS open + submit, other demos' Visit flows) uses most of the 100 SOQL
        Test.startTest();
        System.runAs(tm) { update new Visit(Id = visitId, demo_p_Audit_Status__c = 'Submitted'); }
        Test.stopTest();
        demo_p_Scan_Line__c row = tallyRow(visitId, null, 'SNCOIL0001');
        System.assertEquals(1, row.demo_p_Scanned__c);
        System.assertEquals(0, row.demo_p_Expected__c);
        System.assertEquals(-1, row.demo_p_Accounted__c);
        System.assertEquals(0, row.demo_p_Diff__c);
        System.assertEquals('Completed', audit(visitId).demo_p_Audit_Status__c);
    }

    /**
     * 2026-12-13 (user decision): an ESS takes nothing from the trunk. A unit counted and then used on an ESS still matches
     * (Expected keeps it, Accounted 0); a unit used before it was counted shows as missing (accepted by the user).
     */
    @IsTest
    static void trunkAuditWithEssUseTakesNothing() {
        User tm = u('dptm');
        Id visitId = demo_p_AuditService.create(loc('TM Trunk - Tara Mendez'), null, null, null);
        Id orderId;
        System.runAs(tm) {
            insert new List<demo_p_Scan_Line__c>{
                scan(visitId, 'DP-ASP6F', 'LASP2401', null, 2),   // 3 in the trunk: one was used on the ESS before the count
                scan(visitId, 'DP-MC021', 'LMC2402', null, 2),
                scan(visitId, 'DP-COIL3', null, 'SNCOIL0001', 1), // counted, then used on the ESS
                scan(visitId, 'DP-THROMB', null, 'SNTH0001', 1),
                scan(visitId, 'DP-GS8F', 'LGS2403', null, 4), scan(visitId, 'DP-GS8F', 'LGS2311', null, 1) };
            Id essId = openEssAtA();
            orderId = [SELECT demo_p_Order__c FROM Visit WHERE Id = :essId].demo_p_Order__c;
            insert new List<OrderItem>{ essLine(orderId, 'DP-COIL3', null, 'SNCOIL0001', tm.Id), essLine(orderId, 'DP-ASP6F', 'LASP2401', null, tm.Id) };
            update new Visit(Id = essId, demo_p_ESS_Status__c = 'Submitted');
            update new Visit(Id = visitId, demo_p_Audit_Status__c = 'Submitted');
        }
        for (OrderItem l : [SELECT demo_p_Stock__c, demo_p_Not_In_Stock__c FROM OrderItem WHERE OrderId = :orderId]) {
            System.assert(l.demo_p_Stock__c == null && !l.demo_p_Not_In_Stock__c, 'in TS, no stock link');
        }
        System.assertEquals(1, [SELECT demo_p_Quantity__c FROM demo_p_Non_Serialized_Product__c WHERE demo_p_Serial_Number__c = 'SNCOIL0001'].demo_p_Quantity__c);
        System.assertEquals(3, [SELECT demo_p_Quantity__c FROM demo_p_Non_Serialized_Product__c WHERE demo_p_Lot_Number__c = 'LASP2401'].demo_p_Quantity__c);
        demo_p_Scan_Line__c coil = tallyRow(visitId, null, 'SNCOIL0001');
        System.assertEquals(1, coil.demo_p_Scanned__c);
        System.assertEquals(1, coil.demo_p_Expected__c, 'still expected: the ESS took nothing');
        System.assertEquals(0, coil.demo_p_Accounted__c);
        System.assertEquals(0, coil.demo_p_Diff__c);
        demo_p_Scan_Line__c asp = tallyRow(visitId, 'LASP2401', null);
        System.assertEquals(2, asp.demo_p_Scanned__c);
        System.assertEquals(3, asp.demo_p_Expected__c);
        System.assertEquals(0, asp.demo_p_Accounted__c);
        System.assertEquals(-1, asp.demo_p_Diff__c, 'used before the count: missing');
        System.assertEquals('Discrepancy', audit(visitId).demo_p_Audit_Status__c);
    }

    @IsTest
    static void perfectCountExpiredAndOverdue() {
        User cs = u('dpcs');
        // perfect count goes straight to Completed
        Id maple = demo_p_AuditService.create(loc('Consignment - Maple Ridge Hospital'), null, null, null);
        Id owner = audit(maple).OwnerId;
        System.runAs(new User(Id = owner)) {
            insert new List<demo_p_Scan_Line__c>{ scan(maple, 'DP-MC021', 'lmc2410', null, 2), scan(maple, 'DP-COIL3', null, 'SNCOIL0005', 1) };   // lot match ignores case
            update new Visit(Id = maple, demo_p_Audit_Status__c = 'Submitted');
        }
        System.assertEquals('Completed', audit(maple).demo_p_Audit_Status__c);

        // nothing scanned on a trunk with an expired unit: Discrepancy, expired flagged
        Id csAudit = demo_p_AuditService.create(loc('CS Trunk - Casey Shah'), null, null, null);
        System.runAs(cs) {
            update new Visit(Id = csAudit, demo_p_Audit_Status__c = 'Submitted');
            demo_p_AuditTallyController.Tally t = demo_p_AuditTallyController.getTally(csAudit);
            System.assertEquals('Discrepancy', t.status);
            System.assertEquals(3, t.offCount);
            Boolean sawExpired = false;
            for (demo_p_AuditTallyController.Row r : t.rows) if (r.ident == 'SN SNTH0002') sawExpired = r.expired;
            System.assert(sawExpired, 'expired unit is flagged');
        }

        // overdue sweep
        Id late = demo_p_AuditService.create(loc('ATM Trunk - Alex Turner'), Date.today().addDays(-1), null, 'S6');
        Id onTime = demo_p_AuditService.create(loc('Consignment - Lakeside Medical Center'), Date.today().addDays(5), null, 'S6');
        System.assert(demo_p_AuditService.sweepOverdue() >= 1);
        System.assertEquals('No Scan Submitted', audit(late).demo_p_Audit_Status__c);
        System.assertEquals('New', audit(onTime).demo_p_Audit_Status__c);

        // only demo trunks / consignment can be audited; only Recon Admin may use the button
        try {
            demo_p_AuditService.create(null, null, null, null);
            System.assert(false);
        } catch (demo_p_Config.DemoException e) {
            System.assert(e.getMessage().contains('Field Inventory'));
        }
        System.runAs(cs) {
            try {
                demo_p_AuditCreateController.create(loc('CS Trunk - Casey Shah'), null, null);
                System.assert(false);
            } catch (AuraHandledException e) {
                System.assert(e.getMessage().contains('Recon Admin'), e.getMessage());
            }
        }
    }
}
