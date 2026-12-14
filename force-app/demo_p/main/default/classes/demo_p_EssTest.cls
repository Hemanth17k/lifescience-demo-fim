@IsTest
private class demo_p_EssTest {
    @TestSetup
    static void setup() {
        System.runAs(new User(Id = UserInfo.getUserId())) { demo_p_SeedService.seedUsers(); }
        demo_p_SeedService.seedData();
    }

    static User u(String alias) { return [SELECT Id FROM User WHERE Alias = :alias AND Username LIKE '%.demo_p@fimdemo-%']; }
    static Id hosp(String code) { return [SELECT Id FROM Account WHERE demo_p_Hospital_Code__c = :code].Id; }
    static PricebookEntry pbe(String catalog) {
        return [SELECT Id, UnitPrice, Product2Id FROM PricebookEntry WHERE Product2.demo_p_Catalog_Number__c = :catalog AND Pricebook2Id = :Test.getStandardPricebookId()];
    }
    static Integer n = 0;
    static OrderItem line(Id orderId, String catalog, String lot, String serial, String reason, Id stockOwner) {
        PricebookEntry e = pbe(catalog);
        n++;
        return new OrderItem(OrderId = orderId, PricebookEntryId = e.Id, Quantity = 1, UnitPrice = e.UnitPrice, demo_p_Lot_Number__c = lot,
                             demo_p_Serial_Number__c = serial, demo_p_Reason__c = reason, demo_p_Replenish__c = true,
                             demo_p_Stock_Owner__c = stockOwner, demo_p_Client_Key__c = 'test-' + n + '-' + Crypto.getRandomInteger());
    }
    static Decimal qty(String lotOrSerial) {
        return [SELECT demo_p_Quantity__c FROM demo_p_Non_Serialized_Product__c WHERE demo_p_Lot_Number__c = :lotOrSerial OR demo_p_Serial_Number__c = :lotOrSerial].demo_p_Quantity__c;
    }

    @IsTest
    static void tmSubmitsEssWithCoOwnerStock() {
        User tm = u('dptm'), cs = u('dpcs'), ad = u('dpad');
        Id visitId;
        System.runAs(tm) {
            visitId = demo_p_EssCreateController.createEss(hosp('HOSP-A'), new List<Id>{ cs.Id });
            System.assertEquals(null, [SELECT demo_p_Order__c FROM Visit WHERE Id = :visitId].demo_p_Order__c, 'no Order inside the create request');
            demo_p_EssService.ensureOrders(new Set<Id>{ visitId }); // demo_p_EssOrderJob's work, now (the real job: orderComesRightAfterTheCreate)
        }
        Visit v = [SELECT Id, OwnerId, VisitorId, demo_p_Order__c, demo_p_ESS_Status__c, demo_p_Order__r.Status, demo_p_Order__r.Pricebook2Id,
                          demo_p_Form_Type__c, demo_p_Notes__c, demo_p_Patient_Details__c FROM Visit WHERE Id = :visitId];
        System.assert(v.demo_p_Form_Type__c == null && v.demo_p_Notes__c == null && v.demo_p_Patient_Details__c == null, 'optional form fields stay blank');
        System.assertNotEquals(null, v.demo_p_Order__c, 'Order created');
        System.assertEquals(tm.Id, v.OwnerId);
        System.assertEquals(tm.Id, v.VisitorId, 'Visitor defaults to the rep who owns the ESS');
        System.assertEquals('Draft', v.demo_p_Order__r.Status);
        System.assertEquals('New', v.demo_p_ESS_Status__c);

        System.runAs(tm) {
            demo_p_EssController.Context ctx = demo_p_EssController.getEssContext(visitId);
            System.assertEquals(2, ctx.trunks.size(), 'creator + co-owner trunks');
            System.assert(ctx.isCreator && ctx.isOpen);
            insert new List<OrderItem>{
                line(v.demo_p_Order__c, 'DP-ASP6F', 'LASP2401', null, 'Invoice at Best Price - Charge', null),
                line(v.demo_p_Order__c, 'DP-COIL3', null, 'SNCOIL0001', 'Evaluation - No Charge', null),
                line(v.demo_p_Order__c, 'UNKNOWN', 'RAWBARCODE123', null, 'Invoice at Best Price - Charge', null),
                line(v.demo_p_Order__c, 'DP-MC021', 'LMC2406', null, 'Invoice at Best Price - Charge', cs.Id) };
            System.assertEquals(4, demo_p_EssController.getLines(v.demo_p_Order__c).size(), 'hub reads fresh lines');
            try {
                insert line(v.demo_p_Order__c, 'DP-COIL3', null, 'SNCOIL0001', 'Invoice at Best Price - Charge', null);
                System.assert(false, 'same serial twice must be blocked');
            } catch (DmlException e) {
                System.assert(e.getMessage().contains('already on this ESS'), e.getMessage());
            }
            // Rep removes a wrong line before submit (Billing's OrderItem delete trigger checks the rep's read access).
            OrderItem extra = line(v.demo_p_Order__c, 'DP-GS8F', 'LTEMP', null, 'Invoice at Best Price - Charge', null);
            insert extra;
            delete extra;
        }
        System.assertEquals('Incomplete', [SELECT demo_p_ESS_Status__c FROM Visit WHERE Id = :visitId].demo_p_ESS_Status__c);

        Test.startTest();
        System.runAs(tm) { update new Visit(Id = visitId, demo_p_ESS_Status__c = 'Submitted'); }
        Test.stopTest();

        // 2026-12-13: an ESS takes nothing from the trunks (seeded 3, 1, 2)
        System.assertEquals(3, qty('LASP2401'), 'TM trunk row unchanged');
        System.assertEquals(1, qty('SNCOIL0001'));
        System.assertEquals(2, qty('LMC2406'), 'CS trunk row unchanged');
        Map<String, OrderItem> byLot = new Map<String, OrderItem>();
        for (OrderItem l : [SELECT demo_p_Lot_Number__c, demo_p_Serial_Number__c, UnitPrice, demo_p_Approval_Status__c, demo_p_Not_In_Stock__c, demo_p_Replenish__c,
                                   demo_p_Stock__c FROM OrderItem WHERE OrderId = :v.demo_p_Order__c]) {
            byLot.put(l.demo_p_Serial_Number__c != null ? l.demo_p_Serial_Number__c : l.demo_p_Lot_Number__c, l);
            System.assertEquals(null, l.demo_p_Stock__c, 'no stock link');
        }
        System.assert(!byLot.get('LASP2401').demo_p_Not_In_Stock__c && !byLot.get('SNCOIL0001').demo_p_Not_In_Stock__c, 'in the TM trunk');
        System.assert(!byLot.get('LMC2406').demo_p_Not_In_Stock__c, 'in the co-owner (stock owner) trunk');
        System.assertEquals(0, byLot.get('SNCOIL0001').UnitPrice);
        System.assertEquals('Pending', byLot.get('SNCOIL0001').demo_p_Approval_Status__c);
        System.assert(byLot.get('RAWBARCODE123').demo_p_Not_In_Stock__c);
        System.assert(!byLot.get('RAWBARCODE123').demo_p_Replenish__c);
        System.assertEquals('Not Required', byLot.get('LASP2401').demo_p_Approval_Status__c);

        Visit after = [SELECT demo_p_Approval_Lines_Pending__c, demo_p_Approver__c, demo_p_SAP_Log__c, demo_p_Submitted_On__c FROM Visit WHERE Id = :visitId];
        System.assertEquals(1, after.demo_p_Approval_Lines_Pending__c);
        System.assertEquals(ad.Id, after.demo_p_Approver__c);
        System.assertNotEquals(null, after.demo_p_Submitted_On__c);
        System.assert(after.demo_p_SAP_Log__c.contains('Billing log created — 3 charge lines'), after.demo_p_SAP_Log__c);
        System.assert(after.demo_p_SAP_Log__c.contains('Waiting for AD approval — 1 line'), after.demo_p_SAP_Log__c);

        List<ProductRequest> prs = [SELECT DestinationLocation.demo_p_Rep__c, (SELECT Id FROM ProductRequestLineItems) FROM ProductRequest WHERE demo_p_Visit__c = :visitId];
        System.assertEquals(2, prs.size(), 'one PR for TM trunk, one for CS trunk');
        Set<Id> dest = new Set<Id>();
        for (ProductRequest pr : prs) { dest.add(pr.DestinationLocation.demo_p_Rep__c); System.assertEquals(1, pr.ProductRequestLineItems.size()); }
        System.assert(dest.contains(cs.Id) && dest.contains(tm.Id));

        // locked for the rep after submit
        System.runAs(tm) {
            try {
                update new OrderItem(Id = byLot.get('LASP2401').Id, demo_p_Reason__c = 'Complaint - Charge');
                System.assert(false, 'locked');
            } catch (DmlException e) {
                System.assert(e.getMessage().contains('submitted'), e.getMessage());
            }
        }
        // co-owner can read the ESS, and its Order (CS was added before the Order existed)
        System.assert([SELECT RecordId, HasReadAccess FROM UserRecordAccess WHERE UserId = :cs.Id AND RecordId = :visitId].HasReadAccess);
        System.assert([SELECT RecordId, HasReadAccess FROM UserRecordAccess WHERE UserId = :cs.Id AND RecordId = :v.demo_p_Order__c].HasReadAccess);
    }

    /** 2026-12-12: lines not found in TS Inventory replenish too (to the stock owner's trunk); only UNKNOWN never does. */
    @IsTest
    static void notInTsLinesReplenishToo() {
        User tm = u('dptm'), ad = u('dpad');
        Id visitId;
        System.runAs(tm) {
            visitId = demo_p_EssCreateController.createEss(hosp('HOSP-A'), new List<Id>());
            demo_p_EssService.ensureOrders(new Set<Id>{ visitId }); // demo_p_EssOrderJob's work, now
        }
        Id orderId = [SELECT demo_p_Order__c FROM Visit WHERE Id = :visitId].demo_p_Order__c;
        System.runAs(tm) {
            insert new List<OrderItem>{
                line(orderId, 'DP-ASP6F', 'ZZNOTINTRUNK1', null, 'Invoice at Best Price - Charge', null), // replenished at submit
                line(orderId, 'DP-GS8F', 'ZZNOTINTRUNK2', null, 'Evaluation - No Charge', null),          // waits for the AD
                line(orderId, 'UNKNOWN', 'RAWBARCODE999', null, 'Invoice at Best Price - Charge', null) }; // never replenished
        }
        Test.startTest();
        System.runAs(tm) { update new Visit(Id = visitId, demo_p_ESS_Status__c = 'Submitted'); }
        Test.stopTest();

        Map<String, OrderItem> byLot = new Map<String, OrderItem>();
        for (OrderItem l : [SELECT Id, demo_p_Lot_Number__c, demo_p_Not_In_Stock__c, demo_p_Replenish__c, demo_p_Approval_Status__c, demo_p_Stock_Owner__c
                            FROM OrderItem WHERE OrderId = :orderId]) byLot.put(l.demo_p_Lot_Number__c, l);
        OrderItem charge = byLot.get('ZZNOTINTRUNK1'), eval = byLot.get('ZZNOTINTRUNK2'), unknown = byLot.get('RAWBARCODE999');
        System.assert(charge.demo_p_Not_In_Stock__c && charge.demo_p_Replenish__c, 'not in TS, still replenished');
        System.assertEquals('Not Required', charge.demo_p_Approval_Status__c);
        System.assertEquals(tm.Id, charge.demo_p_Stock_Owner__c, 'stock owner defaults to the visit owner');
        System.assert(eval.demo_p_Not_In_Stock__c && eval.demo_p_Replenish__c);
        System.assertEquals('Pending', eval.demo_p_Approval_Status__c, 'approval reason + replenish needs the AD, whatever the trunk');
        System.assert(unknown.demo_p_Not_In_Stock__c && !unknown.demo_p_Replenish__c, 'UNKNOWN is never replenished');

        Id tmTrunk = demo_p_ReplenishmentService.trunksByRep(new Set<Id>{ tm.Id }).get(tm.Id);
        List<ProductRequestLineItem> items = [SELECT demo_p_Order_Product__c, Parent.DestinationLocationId FROM ProductRequestLineItem WHERE Parent.demo_p_Visit__c = :visitId];
        System.assertEquals(1, items.size(), 'only the charge line before the AD decides');
        System.assertEquals(charge.Id, items[0].demo_p_Order_Product__c);
        System.assertEquals(tmTrunk, items[0].Parent.DestinationLocationId, 'to the rep trunk');
        System.assertEquals(1, [SELECT demo_p_Approval_Lines_Pending__c FROM Visit WHERE Id = :visitId].demo_p_Approval_Lines_Pending__c);

        demo_p_EssApprovalService.Decision d = new demo_p_EssApprovalService.Decision();
        d.lineId = eval.Id; d.approve = true; d.comment = 'ok';
        System.runAs(ad) { demo_p_EssApprovalController.decide(visitId, new List<demo_p_EssApprovalService.Decision>{ d }); }
        items = [SELECT demo_p_Order_Product__c, Parent.DestinationLocationId FROM ProductRequestLineItem WHERE Parent.demo_p_Visit__c = :visitId];
        System.assertEquals(2, items.size(), 'the approved not-in-TS line is requested too');
        for (ProductRequestLineItem i : items) System.assertEquals(tmTrunk, i.Parent.DestinationLocationId);
        String log = [SELECT demo_p_SAP_Log__c FROM Visit WHERE Id = :visitId].demo_p_SAP_Log__c;
        System.assert(!log.contains('no trunk'), log);
    }

    static demo_p_Non_Serialized_Product__c stockRow(Id location, String catalog, String lot, String serial, Integer quantity) {
        return new demo_p_Non_Serialized_Product__c(demo_p_Location__c = location, demo_p_Product__c = pbe(catalog).Product2Id, demo_p_Lot_Number__c = lot,
            demo_p_Serial_Number__c = serial, demo_p_Quantity__c = quantity, demo_p_Expiration_Date__c = Date.today().addDays(200));
    }

    /**
     * 2026-12-13 (user decision): "In TS Inventory" = the stock owner's trunk has a stock row for the product + lot / serial,
     * whatever its quantity. No capacity rule, nothing taken from the trunk, no stock link.
     */
    @IsTest
    static void inTsMeansPresentAndNothingIsTaken() {
        User tm = u('dptm');
        Id tmTrunk = demo_p_ReplenishmentService.trunksByRep(new Set<Id>{ tm.Id }).get(tm.Id);
        insert new List<demo_p_Non_Serialized_Product__c>{
            stockRow(tmTrunk, 'DP-ASP6F', 'ZZQTY0', null, 0),        // used up
            stockRow(tmTrunk, 'DP-GS8F', 'ZZQTY1', null, 1),         // one unit left
            stockRow(tmTrunk, 'DP-COIL3', null, 'ZZSNQTY0', 0) };    // used-up serial
        Id visitId;
        System.runAs(tm) {
            visitId = demo_p_EssCreateController.createEss(hosp('HOSP-A'), new List<Id>());
            demo_p_EssService.ensureOrders(new Set<Id>{ visitId }); // demo_p_EssOrderJob's work, now
        }
        Id orderId = [SELECT demo_p_Order__c FROM Visit WHERE Id = :visitId].demo_p_Order__c;
        System.runAs(tm) {
            // the hub gets the used-up rows too: offline it labels the lines from these primed rows
            Set<String> primed = new Set<String>();
            for (demo_p_EssController.Trunk t : demo_p_EssController.getEssContext(visitId).trunks) {
                for (demo_p_EssController.StockRow s : t.rows) {
                    primed.add((s.serialNumber != null ? s.serialNumber : s.lotNumber) + '=' + (s.quantity == null ? null : s.quantity.intValue()));
                }
            }
            System.assert(primed.contains('ZZQTY0=0') && primed.contains('ZZSNQTY0=0') && primed.contains('ZZQTY1=1'), primed);
            insert new List<OrderItem>{
                line(orderId, 'DP-ASP6F', 'ZZQTY0', null, 'Invoice at Best Price - Charge', null),
                line(orderId, 'DP-GS8F', 'ZZQTY1', null, 'Invoice at Best Price - Charge', null),
                line(orderId, 'DP-GS8F', 'zzqty1', null, 'Invoice at Best Price - Charge', null),    // 2nd unit of the qty-1 lot (case ignored)
                line(orderId, 'DP-COIL3', null, 'ZZSNQTY0', 'Invoice at Best Price - Charge', null),
                line(orderId, 'DP-ASP6F', 'ZZABSENT', null, 'Invoice at Best Price - Charge', null), // in no trunk
                line(orderId, 'DP-ASP6F', 'ZZQTY1', null, 'Invoice at Best Price - Charge', null),   // that lot is another product's
                line(orderId, 'DP-MC021', 'LMC2406', null, 'Invoice at Best Price - Charge', null) }; // only in the CS trunk; stock owner = the rep
        }
        Test.startTest();
        System.runAs(tm) { update new Visit(Id = visitId, demo_p_ESS_Status__c = 'Submitted'); }
        Test.stopTest();

        Map<String, List<OrderItem>> byCode = new Map<String, List<OrderItem>>();
        for (OrderItem l : [SELECT Product2.demo_p_Catalog_Number__c, demo_p_Lot_Number__c, demo_p_Serial_Number__c, demo_p_Not_In_Stock__c,
                                   demo_p_Stock__c, demo_p_Replenish__c, demo_p_Stock_Owner__c FROM OrderItem WHERE OrderId = :orderId]) {
            String k = l.Product2.demo_p_Catalog_Number__c + '|' + (l.demo_p_Serial_Number__c != null ? l.demo_p_Serial_Number__c : l.demo_p_Lot_Number__c).toUpperCase();
            if (!byCode.containsKey(k)) byCode.put(k, new List<OrderItem>());
            byCode.get(k).add(l);
            System.assertEquals(null, l.demo_p_Stock__c, 'no stock link: ' + k);
            System.assertEquals(tm.Id, l.demo_p_Stock_Owner__c, 'stock owner stays: ' + k);
            System.assert(l.demo_p_Replenish__c, 'replenished either way: ' + k);
        }
        System.assert(!byCode.get('DP-ASP6F|ZZQTY0')[0].demo_p_Not_In_Stock__c, 'a qty-0 lot is in TS');
        System.assertEquals(2, byCode.get('DP-GS8F|ZZQTY1').size());
        for (OrderItem l : byCode.get('DP-GS8F|ZZQTY1')) System.assert(!l.demo_p_Not_In_Stock__c, 'both units of a qty-1 lot are in TS');
        System.assert(!byCode.get('DP-COIL3|ZZSNQTY0')[0].demo_p_Not_In_Stock__c, 'a qty-0 serial is in TS');
        System.assert(byCode.get('DP-ASP6F|ZZABSENT')[0].demo_p_Not_In_Stock__c, 'an absent lot is not in TS');
        System.assert(byCode.get('DP-ASP6F|ZZQTY1')[0].demo_p_Not_In_Stock__c, 'same lot, other product: not in TS');
        System.assert(byCode.get('DP-MC021|LMC2406')[0].demo_p_Not_In_Stock__c, 'only the stock owner trunk counts');

        System.assertEquals(0, qty('ZZQTY0'), 'quantities unchanged');
        System.assertEquals(1, qty('ZZQTY1'));
        System.assertEquals(0, qty('ZZSNQTY0'));
        System.assertEquals(2, qty('LMC2406'));
    }

    /**
     * Lines from before 2026-12-13 keep their stock link and the unit their submit took is not restored. A reopened ESS's
     * resubmit takes nothing and leaves the link (the old submit's link and -1 are simulated).
     */
    @IsTest
    static void resubmitKeepsOldLinksAndTakesNothing() {
        User tm = u('dptm');
        Id visitId;
        System.runAs(tm) {
            visitId = demo_p_EssCreateController.createEss(hosp('HOSP-A'), new List<Id>());
            demo_p_EssService.ensureOrders(new Set<Id>{ visitId }); // demo_p_EssOrderJob's work, now
        }
        Id orderId = [SELECT demo_p_Order__c FROM Visit WHERE Id = :visitId].demo_p_Order__c;
        OrderItem l = line(orderId, 'DP-ASP6F', 'LASP2401', null, 'Invoice at Best Price - Charge', null);
        System.runAs(tm) { insert l; }
        Test.startTest();
        System.runAs(tm) { update new Visit(Id = visitId, demo_p_ESS_Status__c = 'Submitted'); }
        demo_p_Non_Serialized_Product__c row = [SELECT Id FROM demo_p_Non_Serialized_Product__c WHERE demo_p_Lot_Number__c = 'LASP2401'];
        System.assertEquals(3, qty('LASP2401'), 'the submit took nothing');
        System.assertEquals(null, [SELECT demo_p_Stock__c FROM OrderItem WHERE Id = :l.Id].demo_p_Stock__c);
        // what the submit did before 2026-12-13: link the row and take the unit
        update new demo_p_Non_Serialized_Product__c(Id = row.Id, demo_p_Quantity__c = 2);
        demo_p_EssLock.withBypass(new List<OrderItem>{ new OrderItem(Id = l.Id, demo_p_Stock__c = row.Id) });
        // reopened (Back Office / admin) and submitted again
        demo_p_EssLock.withBypass(new List<Visit>{ new Visit(Id = visitId, demo_p_ESS_Status__c = 'Incomplete') });
        System.runAs(tm) { update new Visit(Id = visitId, demo_p_ESS_Status__c = 'Submitted'); }
        Test.stopTest();

        OrderItem after = [SELECT demo_p_Stock__c, demo_p_Not_In_Stock__c FROM OrderItem WHERE Id = :l.Id];
        System.assertEquals(row.Id, after.demo_p_Stock__c, 'an old line keeps its link');
        System.assert(!after.demo_p_Not_In_Stock__c);
        System.assertEquals(2, qty('LASP2401'), 'not taken again, not restored');
    }

    /** A replenished line whose stock owner has no trunk is reported on the SAP panel, never dropped silently. */
    @IsTest
    static void replenishWithoutTrunkIsReported() {
        User tm = u('dptm');
        Id visitId;
        System.runAs(tm) {
            visitId = demo_p_EssCreateController.createEss(hosp('HOSP-A'), new List<Id>());
            demo_p_EssService.ensureOrders(new Set<Id>{ visitId }); // demo_p_EssOrderJob's work, now
        }
        Id orderId = [SELECT demo_p_Order__c FROM Visit WHERE Id = :visitId].demo_p_Order__c;
        // in memory: the running admin has no trunk (lines on an ESS only take the rep or co-owners as stock owner)
        OrderItem l = new OrderItem(OrderId = orderId, Product2Id = pbe('DP-ASP6F').Product2Id, demo_p_Stock_Owner__c = UserInfo.getUserId());
        Map<Id, List<String>> sap = demo_p_ReplenishmentService.raise(new List<OrderItem>{ l }, new Map<Id, Id>{ orderId => visitId }, null);
        System.assertEquals('Replenishment not requested — 1 line: no trunk for the stock owner', sap.get(visitId)[0]);
        System.assertEquals(0, [SELECT COUNT() FROM ProductRequest WHERE demo_p_Visit__c = :visitId]);
    }

    @IsTest
    static void coOwnerRules() {
        User tm = u('dptm'), atm = u('dpatm');
        System.runAs(tm) {
            List<demo_p_EssCreateController.Option> cand = demo_p_EssCreateController.getCoOwnerCandidates(hosp('HOSP-A'));
            System.assertEquals(1, cand.size(), 'only CS on A (AD is not a field rep)');
            try {
                demo_p_EssCreateController.createEss(hosp('HOSP-A'), new List<Id>{ atm.Id });
                System.assert(false, 'ATM is not on A');
            } catch (AuraHandledException e) {
                System.assert(e.getMessage().contains('field reps'), e.getMessage());
            }
        }
        User ad = u('dpad');
        System.runAs(ad) {
            try {
                demo_p_EssCreateController.createEss(hosp('HOSP-A'), null);
                System.assert(false, 'AD has no trunk');
            } catch (AuraHandledException e) {
                System.assert(e.getMessage().contains('trunk'), e.getMessage());
            }
        }
    }

    static AccountTeamMember team(Id accountId, Id userId, String role) {
        return new AccountTeamMember(AccountId = accountId, UserId = userId, TeamMemberRole = role, AccountAccessLevel = 'Read',
                                     OpportunityAccessLevel = 'None', CaseAccessLevel = 'None');
    }

    /** A business record type like the shared base-demo accounts' (the admin's default Account RT can be a person-account RT). */
    static Id businessRt() {
        Map<String, Schema.RecordTypeInfo> rts = Schema.SObjectType.Account.getRecordTypeInfosByDeveloperName();
        for (String n : new List<String>{ 'SDO_Account_Simple', 'Business_Account', 'StandardAccount' }) {
            if (rts.containsKey(n) && rts.get(n).isActive() && rts.get(n).isAvailable()) return rts.get(n).getRecordTypeId();
        }
        return null;
    }

    /**
     * 2026-12-13: the shared base-demo accounts (not Hospital RT, owned by other demos' users) join the New ESS picker through a
     * field-rep team row (TM / ATM / CS). Their owner is neither offered nor accepted as a co-owner; the TM comes from the team row,
     * and the AD team row still routes approvals. Stand-ins here are owned by the running admin (a non-demo user).
     */
    @IsTest
    static void sharedAccountThroughTeamRow() {
        User tm = u('dptm'), atm = u('dpatm'), cs = u('dpcs'), ad = u('dpad');
        Id owner = UserInfo.getUserId();
        Id hospA = hosp('HOSP-A');
        Account shared = new Account(Name = 'Zeta Shared Account');     // sorts after our hospitals
        Account adOnly = new Account(Name = 'Alpha AD-only Account');   // Tara is on its team, but not as a field rep
        Id rt = businessRt();
        if (rt != null) { shared.put('RecordTypeId', rt); adOnly.put('RecordTypeId', rt); }
        insert new List<Account>{ shared, adOnly };
        for (Account a : [SELECT RecordType.DeveloperName, OwnerId FROM Account WHERE Id IN :new List<Id>{ shared.Id, adOnly.Id }]) {
            System.assert(a.RecordType == null || a.RecordType.DeveloperName != 'demo_p_Hospital', 'stand-ins are not Hospital RT');
            System.assertEquals(owner, a.OwnerId, 'owned by a non-demo user');
        }
        insert new List<AccountTeamMember>{
            team(shared.Id, tm.Id, 'TM'), team(shared.Id, atm.Id, 'ATM'), team(shared.Id, ad.Id, 'AD'), team(adOnly.Id, tm.Id, 'AD') };

        // picker: our hospitals + the TM team-row account, sorted by name; an AD-role row doesn't count
        System.runAs(tm) {
            List<String> names = new List<String>();
            for (demo_p_EssCreateController.Option o : demo_p_EssCreateController.getMyHospitals()) names.add(o.label);
            System.assertEquals(new List<String>{ 'Lakeside Medical Center', 'Maple Ridge Hospital', 'Northgate General', 'Zeta Shared Account' }, names);
        }
        // a Hospital the rep is also on the team of is listed once; no field-rep row, no shared account
        System.runAs(cs) {
            Set<Id> seen = new Set<Id>();
            Integer northgate = 0;
            for (demo_p_EssCreateController.Option o : demo_p_EssCreateController.getMyHospitals()) {
                System.assert(seen.add(o.value), 'listed twice: ' + o.label);
                if (o.value == hospA) northgate++;
            }
            System.assertEquals(1, northgate, 'Northgate General (CS team row + Hospital RT) once');
            System.assert(!seen.contains(shared.Id) && !seen.contains(adOnly.Id));
            // on our Hospitals the owner (the TM) is still offered as TM
            Boolean ownerOffered = false;
            for (demo_p_EssCreateController.Option o : demo_p_EssCreateController.getCoOwnerCandidates(hospA)) {
                if (o.value == tm.Id) ownerOffered = o.label.endsWith('(TM)');
            }
            System.assert(ownerOffered, 'Hospital owner offered as TM');
        }

        // candidates on the shared account: team field reps only, the owner is not one
        Map<Id, String> cand = demo_p_EssSharingService.candidates(shared.Id);
        System.assert(!cand.containsKey(owner), 'the non-demo owner is not a candidate');
        System.assertEquals('TM', cand.get(tm.Id), 'TM from the team row');
        System.assertEquals('ATM', cand.get(atm.Id));
        System.assert(!cand.containsKey(ad.Id), 'AD is not a field rep');

        Id visitId;
        System.runAs(tm) {
            List<demo_p_EssCreateController.Option> opts = demo_p_EssCreateController.getCoOwnerCandidates(shared.Id);
            System.assertEquals(1, opts.size(), 'only the ATM (not the owner, the AD or the TM herself)');
            System.assertEquals(atm.Id, opts[0].value);
            try {
                demo_p_EssCreateController.createEss(shared.Id, new List<Id>{ owner });
                System.assert(false, 'the account owner is not on the team');
            } catch (AuraHandledException e) {
                System.assert(e.getMessage().contains('field reps'), e.getMessage());
            }
            demo_p_EssCreateController.Created c = demo_p_EssCreateController.createForm(shared.Id, Date.today(), new List<Id>{ atm.Id }, null, null, null);
            System.assertEquals('Zeta Shared Account', c.hospital);
            visitId = c.visitId;
            demo_p_EssService.ensureOrders(new Set<Id>{ visitId }); // demo_p_EssOrderJob's work, now
        }

        // AD approval routing through the AD team row
        Id orderId = [SELECT demo_p_Order__c FROM Visit WHERE Id = :visitId].demo_p_Order__c;
        System.assertNotEquals(null, orderId, 'Order created on the shared account');
        System.runAs(tm) { insert line(orderId, 'DP-COIL3', null, 'SNCOIL0001', 'Evaluation - No Charge', null); }
        Test.startTest();
        System.runAs(tm) { update new Visit(Id = visitId, demo_p_ESS_Status__c = 'Submitted'); }
        Test.stopTest();
        Visit after = [SELECT demo_p_Approver__c, demo_p_Approval_Lines_Pending__c FROM Visit WHERE Id = :visitId];
        System.assertEquals(ad.Id, after.demo_p_Approver__c, 'AD found through the team row');
        System.assertEquals(1, after.demo_p_Approval_Lines_Pending__c);
    }

    @IsTest
    static void newFormSavesFields() {
        User tm = u('dptm'), cs = u('dpcs');
        System.runAs(tm) {
            Date d = Date.today().addDays(3);
            demo_p_EssCreateController.Created c = demo_p_EssCreateController.createForm(hosp('HOSP-A'), d, new List<Id>{ cs.Id }, 'Case cover', 'Bring sizers', 'MRN 123');
            Visit v = [SELECT Name, PlannedVisitStartTime, demo_p_Visit_Date__c, demo_p_Form_Type__c, demo_p_Notes__c, demo_p_Patient_Details__c, RecordType.DeveloperName, Account.Name
                       FROM Visit WHERE Id = :c.visitId];
            System.assertEquals('demo_p_ESS', v.RecordType.DeveloperName);
            System.assertEquals(d, v.demo_p_Visit_Date__c, 'Visit Date stores the form date as entered');
            System.assertEquals(d, v.PlannedVisitStartTime.date(), 'planned start on the same day in the user time zone');
            System.assertEquals(d, c.visitDate, 'success panel shows the stored Visit Date');
            System.assertEquals('Case cover', v.demo_p_Form_Type__c);
            System.assertEquals('Bring sizers', v.demo_p_Notes__c);
            System.assertEquals('MRN 123', v.demo_p_Patient_Details__c);
            System.assertEquals(v.Name, c.visitName);
            System.assertEquals(v.Account.Name, c.hospital);
            System.assertEquals(1, c.coOwners.size(), 'co-owner names for the success panel');
        }
    }

    // ---------- 2026-12-13: the Order is made right after the create request (demo_p_EssOrderJob), 04_ESS.md §4.13 ----------

    static Integer orderCount(Id visitId) { return [SELECT COUNT() FROM Order WHERE demo_p_Visit__c = :visitId]; }
    static Boolean canRead(Id userId, Id recordId) {
        return [SELECT RecordId, HasReadAccess FROM UserRecordAccess WHERE UserId = :userId AND RecordId = :recordId].HasReadAccess;
    }

    /** The create request saves the Visit and co-owners only; the queued job makes the Order, links it and shares it with the co-owners. */
    @IsTest
    static void orderComesRightAfterTheCreate() {
        User tm = u('dptm'), cs = u('dpcs');
        Id visitId;
        Test.startTest();
        System.runAs(tm) {
            visitId = demo_p_EssCreateController.createForm(hosp('HOSP-A'), Date.today(), new List<Id>{ cs.Id }, null, null, null).visitId;
            demo_p_EssController.OrderState s = demo_p_EssController.getOrderState(visitId);
            System.assertEquals('pending', s.state, 'the hub shows Preparing the ESS…');
            System.assertEquals(null, s.orderId, 'no Order inside the create request');
            try {
                update new Visit(Id = visitId, demo_p_ESS_Status__c = 'Submitted');
                System.assert(false, 'no submit before the Order exists');
            } catch (DmlException e) {
                System.assert(e.getMessage().contains('still being prepared'), e.getMessage());
            }
        }
        System.assert(demo_p_EssOrderJob.enqueued.contains(visitId), 'the Visit trigger queued the job');
        Test.stopTest(); // runs demo_p_EssOrderJob

        Visit v = [SELECT demo_p_Order__c, demo_p_Order__r.Status, demo_p_Order__r.OwnerId, demo_p_Order__r.Pricebook2Id, demo_p_Order__r.AccountId,
                          demo_p_SAP_Log__c FROM Visit WHERE Id = :visitId];
        System.assertNotEquals(null, v.demo_p_Order__c, 'the job made and linked the Order');
        System.assertEquals('Draft', v.demo_p_Order__r.Status);
        System.assertEquals(tm.Id, v.demo_p_Order__r.OwnerId);
        System.assertEquals(Test.getStandardPricebookId(), v.demo_p_Order__r.Pricebook2Id);
        System.assertEquals(hosp('HOSP-A'), v.demo_p_Order__r.AccountId);
        System.assertEquals(1, orderCount(visitId));
        System.assert(String.isBlank(v.demo_p_SAP_Log__c) || !v.demo_p_SAP_Log__c.contains('ESS order'), 'nothing on the SAP panel when it works');
        // CS was added in the create request, before the Order existed: the job shared the Order too
        System.assert(canRead(cs.Id, v.demo_p_Order__c), 'co-owner reads the Order');
        System.assertEquals(1, [SELECT COUNT() FROM OrderShare WHERE OrderId = :v.demo_p_Order__c AND UserOrGroupId = :cs.Id AND RowCause = 'Manual']);
        System.runAs(tm) {
            demo_p_EssController.OrderState s = demo_p_EssController.getOrderState(visitId);
            System.assertEquals('ready', s.state);
            System.assertEquals(v.demo_p_Order__c, s.orderId);
        }
    }

    /** A second run, a retry or an Order already made for the Visit never gives it two Orders. */
    @IsTest
    static void orderJobIsIdempotent() {
        User tm = u('dptm');
        Id visitId;
        Order other;
        System.runAs(tm) {
            visitId = demo_p_EssCreateController.createEss(hosp('HOSP-A'), new List<Id>());
            // something else already made an Order for this ESS (not linked yet), e.g. an earlier run whose link failed
            other = demo_p_EssService.newOrder([SELECT Id, OwnerId, AccountId FROM Visit WHERE Id = :visitId]);
            insert other;
        }
        Test.startTest();
        System.runAs(tm) {
            System.enqueueJob(new demo_p_EssOrderJob(new Set<Id>{ visitId }));
            System.enqueueJob(new demo_p_EssOrderJob(new Set<Id>{ visitId })); // the same job twice
        }
        Test.stopTest();
        System.assertEquals(other.Id, [SELECT demo_p_Order__c FROM Visit WHERE Id = :visitId].demo_p_Order__c, 'the existing Order is linked');
        System.assertEquals(1, orderCount(visitId), 'no second Order');
        // once linked, another run has nothing to do
        System.assert(demo_p_EssService.ensureOrders(new Set<Id>{ visitId }).isEmpty());
        System.assertEquals(1, orderCount(visitId));
        // the trigger queues one job per Visit per transaction
        demo_p_EssOrderJob.enqueue(new Set<Id>{ visitId });
        System.assertEquals(1, orderCount(visitId));
    }

    /** A co-owner added from the ESS page while the Order is still missing gets the Order share from the job; removing them takes it away. */
    @IsTest
    static void coOwnerAddedBeforeTheOrderGetsItsShare() {
        User tm = u('dptm'), cs = u('dpcs');
        Id visitId;
        System.runAs(tm) {
            visitId = demo_p_EssCreateController.createEss(hosp('HOSP-A'), new List<Id>());
            demo_p_EssCreateController.addCoOwners(visitId, new List<Id>{ cs.Id });
        }
        System.assertEquals(null, [SELECT demo_p_Order__c FROM Visit WHERE Id = :visitId].demo_p_Order__c);
        System.assert(canRead(cs.Id, visitId), 'the Visit is shared at once');
        Test.startTest();
        System.runAs(tm) { System.enqueueJob(new demo_p_EssOrderJob(new Set<Id>{ visitId })); }
        Test.stopTest();
        Id orderId = [SELECT demo_p_Order__c FROM Visit WHERE Id = :visitId].demo_p_Order__c;
        System.assertNotEquals(null, orderId);
        System.assert(canRead(cs.Id, orderId), 'the job shared the Order with the earlier co-owner');

        Id rowId = [SELECT Id FROM demo_p_ESS_Co_Owner__c WHERE demo_p_Visit__c = :visitId].Id;
        System.runAs(tm) { demo_p_EssCreateController.removeCoOwner(rowId); }
        System.assertEquals(0, [SELECT COUNT() FROM OrderShare WHERE OrderId = :orderId AND UserOrGroupId = :cs.Id AND RowCause = 'Manual'], 'Order share removed');
        System.assertEquals(0, [SELECT COUNT() FROM VisitShare WHERE ParentId = :visitId AND UserOrGroupId = :cs.Id AND RowCause = 'Manual'], 'Visit share removed');
    }

    /** A failed Order goes to the SAP panel, the hub sees "failed", and Try again (owner only) makes it once it can. */
    @IsTest
    static void failedOrderIsReportedAndRetried() {
        User tm = u('dptm'), atm = u('dpatm');
        Id visitId;
        System.runAs(tm) { visitId = demo_p_EssCreateController.createEss(hosp('HOSP-A'), new List<Id>()); }
        demo_p_EssService.failOrdersForTest = true; // e.g. a managed package's Order rule rejects it
        Test.startTest();
        System.runAs(tm) { System.enqueueJob(new demo_p_EssOrderJob(new Set<Id>{ visitId })); }
        Test.stopTest();

        Visit v = [SELECT demo_p_Order__c, demo_p_SAP_Log__c FROM Visit WHERE Id = :visitId];
        System.assertEquals(null, v.demo_p_Order__c);
        System.assert(v.demo_p_SAP_Log__c.contains(demo_p_EssService.ORDER_FAILED), v.demo_p_SAP_Log__c);
        System.assertEquals(0, orderCount(visitId));
        demo_p_EssController.OrderState s;
        System.runAs(tm) { s = demo_p_EssController.getOrderState(visitId); }
        System.assertEquals('failed', s.state);
        System.assert(s.message.startsWith(demo_p_EssService.ORDER_FAILED), s.message);

        System.runAs(tm) { s = demo_p_EssController.retryOrder(visitId); }
        System.assertEquals('failed', s.state, 'still failing: the reason comes back');
        System.assertNotEquals(null, s.message);
        System.runAs(atm) {
            try {
                demo_p_EssController.retryOrder(visitId);
                System.assert(false, 'only the ESS owner retries');
            } catch (AuraHandledException e) {
                System.assert(String.isNotBlank(e.getMessage()));
            }
        }

        demo_p_EssService.failOrdersForTest = false;
        System.runAs(tm) { s = demo_p_EssController.retryOrder(visitId); }
        System.assertEquals('ready', s.state);
        System.assertNotEquals(null, s.orderId);
        System.assertEquals(null, s.message);
        String log = [SELECT demo_p_SAP_Log__c FROM Visit WHERE Id = :visitId].demo_p_SAP_Log__c;
        System.assert(log.contains(demo_p_EssService.ORDER_CREATED), log);
        System.assertEquals(null, demo_p_EssService.orderProblem(log), 'the failure is resolved');
        System.runAs(tm) { System.assertEquals(s.orderId, demo_p_EssController.retryOrder(visitId).orderId, 'Try again after it worked: same Order'); }
        System.assertEquals(1, orderCount(visitId));
    }

    /** No free queueable slot (e.g. the ESS is inserted inside another async job): the Order is made in the request, as before. */
    @IsTest
    static void noQueueableSlotMakesTheOrderAtOnce() {
        User tm = u('dptm');
        demo_p_EssOrderJob.noSlotForTest = true;
        Id visitId;
        System.runAs(tm) { visitId = demo_p_EssCreateController.createEss(hosp('HOSP-A'), new List<Id>()); }
        System.assertNotEquals(null, [SELECT demo_p_Order__c FROM Visit WHERE Id = :visitId].demo_p_Order__c);
        System.assertEquals(1, orderCount(visitId));
        System.assertEquals(null, demo_p_EssService.orderProblem(null));
        System.assertEquals(null, demo_p_EssService.orderProblem('10:00  Billing log created — 1 charge line'));
    }

    @IsTest
    static void receiveAddsStock() {
        Id trunk = [SELECT Id FROM Location WHERE Name = 'TM Trunk - Tara Mendez'].Id;
        ProductRequest pr = new ProductRequest(Status = 'Submitted', DestinationLocationId = trunk);
        pr.put('RecordTypeId', demo_p_Config.rtId('ProductRequest', 'demo_p_Replenishment'));
        insert pr;
        insert new ProductRequestLineItem(ParentId = pr.Id, Product2Id = pbe('DP-GS8F').Product2Id, QuantityRequested = 1, DestinationLocationId = trunk);
        Integer before = [SELECT COUNT() FROM demo_p_Non_Serialized_Product__c WHERE demo_p_Location__c = :trunk];
        Test.startTest();
        demo_p_ReplenishmentService.ship(new Set<Id>{ pr.Id });
        System.assertEquals('In Progress', [SELECT Status FROM ProductRequest WHERE Id = :pr.Id].Status);
        demo_p_ReplenishmentService.receive(new Set<Id>{ pr.Id });
        Test.stopTest();
        System.assertEquals('Received', [SELECT Status FROM ProductRequest WHERE Id = :pr.Id].Status);
        System.assertEquals(before + 1, [SELECT COUNT() FROM demo_p_Non_Serialized_Product__c WHERE demo_p_Location__c = :trunk]);
    }
}
