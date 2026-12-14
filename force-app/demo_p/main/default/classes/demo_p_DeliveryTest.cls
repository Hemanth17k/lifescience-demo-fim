/**
 * demo_p My Delivery (Docs/demo_p_Build/10_My_Delivery.md): demo_p_DeliveryController.getMyDeliveries and the step dates /
 * tracking number that demo_p_ReplenishmentService ship() / receive() stamp.
 */
@IsTest
private class demo_p_DeliveryTest {
    @TestSetup
    static void setup() {
        System.runAs(new User(Id = UserInfo.getUserId())) { demo_p_SeedService.seedUsers(); }
        demo_p_SeedService.seedData();
    }

    static final String TM_TRUNK = 'TM Trunk - Tara Mendez';
    static final String ATM_TRUNK = 'ATM Trunk - Alex Turner';

    static User u(String alias) { return [SELECT Id FROM User WHERE Alias = :alias AND Username LIKE '%.demo_p@fimdemo-%']; }
    static Id trunk(String name) { return [SELECT Id FROM Location WHERE Name = :name].Id; }
    static Id product(String code) { return [SELECT Id FROM Product2 WHERE ProductCode = :code AND demo_p_Catalog_Number__c = :code].Id; }

    /** A replenishment request to a trunk, owned by its rep (as raise() does), one line per unit, status Submitted. */
    static ProductRequest request(String trunkName, User owner, List<String> codes) {
        Id t = trunk(trunkName);
        ProductRequest pr = new ProductRequest(Status = 'Submitted', DestinationLocationId = t, OwnerId = owner.Id);
        pr.put('RecordTypeId', demo_p_Config.rtId('ProductRequest', 'demo_p_Replenishment'));
        insert pr;
        List<ProductRequestLineItem> items = new List<ProductRequestLineItem>();
        for (String c : codes) {
            ProductRequestLineItem i = new ProductRequestLineItem(ParentId = pr.Id, Product2Id = product(c), QuantityRequested = 1,
                                                                  DestinationLocationId = t, Status = 'Submitted');
            i.put('RecordTypeId', demo_p_Config.rtId('ProductRequestLineItem', 'demo_p_Replenishment'));
            items.add(i);
        }
        insert items;
        return pr;
    }

    static ProductRequest stamps(Id prId) {
        return [SELECT Status, demo_p_Shipped_On__c, demo_p_Delivered_On__c, demo_p_Tracking_Number__c FROM ProductRequest WHERE Id = :prId];
    }

    static List<demo_p_DeliveryController.Delivery> deliveriesOf(User rep) {
        List<demo_p_DeliveryController.Delivery> res;
        System.runAs(rep) { res = demo_p_DeliveryController.getMyDeliveries().deliveries; }
        return res;
    }

    static demo_p_DeliveryController.Delivery find(List<demo_p_DeliveryController.Delivery> ds, Id prId) {
        for (demo_p_DeliveryController.Delivery d : ds) if (d.id == prId) return d;
        return null;
    }

    /** Noon, n days before today, in the rep's time zone (well away from midnight). */
    static Datetime daysAgo(User rep, Integer n) {
        Datetime res;
        System.runAs(rep) { res = Datetime.newInstance(Date.today().addDays(-n), Time.newInstance(12, 0, 0, 0)); }
        return res;
    }

    static Date today(User rep) {
        Date res;
        System.runAs(rep) { res = Date.today(); }
        return res;
    }

    /** Submitted -> Requested -> (Ship + tracking) Shipped -> (Receive) Delivered; lines grouped by product. */
    @IsTest
    static void statusMapLinesAndTracking() {
        User tm = u('dptm');
        ProductRequest pr = request(TM_TRUNK, tm, new List<String>{ 'DP-GS8F', 'DP-THROMB', 'DP-GS8F' });

        demo_p_DeliveryController.Delivery d = find(deliveriesOf(tm), pr.Id);
        System.assertNotEquals(null, d, 'request to my trunk is listed');
        System.assertEquals('Requested', d.status);
        System.assertEquals(1, d.step);
        System.assertEquals(today(tm), d.stepDate);
        System.assertEquals(null, d.trackingNumber);
        System.assertEquals(2, d.lines.size(), 'one row per product (raise() writes one line per unit)');
        System.assertEquals('DP-GS8F', d.lines[0].productCode);
        System.assertEquals('Guide Sheath 8F', d.lines[0].productName);
        System.assertEquals(2, d.lines[0].quantity.intValue());
        System.assertEquals('DP-THROMB', d.lines[1].productCode);
        System.assertEquals(1, d.lines[1].quantity.intValue());

        Test.startTest();
        demo_p_ReplenishmentService.ship(new Set<Id>{ pr.Id }, ' 7712 4409 3381 ');
        ProductRequest s = stamps(pr.Id);
        System.assertEquals('In Progress', s.Status);
        System.assertEquals('771244093381', s.demo_p_Tracking_Number__c, 'spaces dropped');
        System.assertNotEquals(null, s.demo_p_Shipped_On__c, 'Shipped On stamped by ship()');
        System.assertEquals(null, s.demo_p_Delivered_On__c);
        d = find(deliveriesOf(tm), pr.Id);
        System.assertEquals('Shipped', d.status);
        System.assertEquals(2, d.step);
        System.assertEquals('771244093381', d.trackingNumber);
        System.assertEquals(s.demo_p_Shipped_On__c, d.stepAt);

        // ship again: not Submitted any more, nothing changes
        demo_p_ReplenishmentService.ship(new Set<Id>{ pr.Id }, '999');
        System.assertEquals('771244093381', stamps(pr.Id).demo_p_Tracking_Number__c);

        // an earlier ship date stays when the request is received from In Progress
        Datetime shipped = daysAgo(tm, 1);
        update new ProductRequest(Id = pr.Id, demo_p_Shipped_On__c = shipped);
        demo_p_ReplenishmentService.receive(new Set<Id>{ pr.Id });
        Test.stopTest();

        s = stamps(pr.Id);
        System.assertEquals('Received', s.Status);
        System.assertEquals(shipped, s.demo_p_Shipped_On__c, 'receive() from In Progress keeps Shipped On');
        System.assertNotEquals(null, s.demo_p_Delivered_On__c, 'Delivered On stamped by receive()');
        System.assertEquals('771244093381', s.demo_p_Tracking_Number__c);
        d = find(deliveriesOf(tm), pr.Id);
        System.assertEquals('Delivered', d.status);
        System.assertEquals(3, d.step);
        System.assertEquals(today(tm), d.stepDate);
        System.assertEquals(s.demo_p_Delivered_On__c, d.stepAt);
        System.assertEquals('771244093381', d.trackingNumber);
    }

    /** Receive straight from Submitted stamps both dates; the invocable ship (scenario job) stores no tracking number. */
    @IsTest
    static void receiveFromSubmittedAndInvocableShip() {
        User tm = u('dptm');
        ProductRequest direct = request(TM_TRUNK, tm, new List<String>{ 'DP-ASP6F' });
        ProductRequest viaJob = request(TM_TRUNK, tm, new List<String>{ 'DP-MC021' });
        Test.startTest();
        demo_p_ReplenishmentService.receive(new Set<Id>{ direct.Id });
        demo_p_ReplenishmentService.shipInvocable(new List<Id>{ viaJob.Id });
        Test.stopTest();
        ProductRequest s = stamps(direct.Id);
        System.assertEquals('Received', s.Status);
        System.assertNotEquals(null, s.demo_p_Shipped_On__c, 'straight from Submitted: Shipped On stamped too');
        System.assertEquals(s.demo_p_Delivered_On__c, s.demo_p_Shipped_On__c);
        s = stamps(viaJob.Id);
        System.assertEquals('In Progress', s.Status);
        System.assertNotEquals(null, s.demo_p_Shipped_On__c);
        System.assertEquals(null, s.demo_p_Tracking_Number__c);
    }

    /** 3-day window on the latest step date (user's time zone), newest first; Cancelled never shows. */
    @IsTest
    static void windowUsesTheLatestStepDate() {
        User tm = u('dptm');
        ProductRequest fresh = request(TM_TRUNK, tm, new List<String>{ 'DP-MC021' });
        ProductRequest yesterday = request(TM_TRUNK, tm, new List<String>{ 'DP-MC021' });
        ProductRequest twoDays = request(TM_TRUNK, tm, new List<String>{ 'DP-MC021' });
        ProductRequest threeDays = request(TM_TRUNK, tm, new List<String>{ 'DP-MC021' });
        ProductRequest lateDelivery = request(TM_TRUNK, tm, new List<String>{ 'DP-GS8F' });
        ProductRequest oldDelivery = request(TM_TRUNK, tm, new List<String>{ 'DP-GS8F' });
        ProductRequest cancelled = request(TM_TRUNK, tm, new List<String>{ 'DP-GS8F' });
        Test.setCreatedDate(yesterday.Id, daysAgo(tm, 1));
        Test.setCreatedDate(twoDays.Id, daysAgo(tm, 2));
        Test.setCreatedDate(threeDays.Id, daysAgo(tm, 3));
        Test.setCreatedDate(lateDelivery.Id, daysAgo(tm, 5));
        Test.setCreatedDate(oldDelivery.Id, daysAgo(tm, 6));
        update new List<ProductRequest>{
            new ProductRequest(Id = oldDelivery.Id, Status = 'Received', demo_p_Shipped_On__c = daysAgo(tm, 5), demo_p_Delivered_On__c = daysAgo(tm, 3)),
            new ProductRequest(Id = cancelled.Id, Status = 'Cancelled') };

        Test.startTest();
        demo_p_ReplenishmentService.receive(new Set<Id>{ lateDelivery.Id }); // requested 5 days ago, delivered today
        Test.stopTest();

        List<demo_p_DeliveryController.Delivery> ds = deliveriesOf(tm);
        System.assertEquals(4, ds.size(), 'today, yesterday, 2 days ago, and the late delivery');
        System.assertEquals(null, find(ds, threeDays.Id), 'requested 3 days ago: dropped');
        System.assertEquals(null, find(ds, oldDelivery.Id), 'delivered 3 days ago: dropped');
        System.assertEquals(null, find(ds, cancelled.Id), 'Cancelled is not a delivery');
        demo_p_DeliveryController.Delivery late = find(ds, lateDelivery.Id);
        System.assertEquals('Delivered', late.status);
        System.assertEquals(today(tm), late.stepDate);
        System.assertEquals(today(tm).addDays(-2), find(ds, twoDays.Id).stepDate);
        // newest first: the two from today (same second possible), then yesterday, then 2 days ago
        System.assertEquals(new Set<Id>{ fresh.Id, lateDelivery.Id }, new Set<Id>{ ds[0].id, ds[1].id });
        System.assertEquals(yesterday.Id, ds[2].id);
        System.assertEquals(twoDays.Id, ds[3].id);
        System.assertEquals(3, [SELECT COUNT() FROM ProductRequest WHERE Id IN :new List<Id>{ threeDays.Id, oldDelivery.Id, cancelled.Id }],
                            'nothing is deleted');
    }

    /** Only requests to my own trunk, also those a co-owner's ESS raised from my stock; a user without a trunk sees none. */
    @IsTest
    static void onlyMyTrunk() {
        User tm = u('dptm'), atm = u('dpatm'), cs = u('dpcs'), ad = u('dpad');
        ProductRequest atms = request(ATM_TRUNK, atm, new List<String>{ 'DP-ASP6F' });
        // CS's ESS used one unit from Tara's trunk: raise() sends the replacement to Tara's trunk, owned by Tara
        Test.startTest();
        System.runAs(cs) {
            demo_p_ReplenishmentService.raise(new List<OrderItem>{ new OrderItem(Product2Id = product('DP-THROMB'), demo_p_Stock_Owner__c = tm.Id) },
                                              new Map<Id, Id>(), null);
        }
        Test.stopTest();
        ProductRequest fromCoOwner = [SELECT Id, OwnerId FROM ProductRequest WHERE DestinationLocationId = :trunk(TM_TRUNK)];
        System.assertEquals(tm.Id, fromCoOwner.OwnerId);

        List<demo_p_DeliveryController.Delivery> mine = deliveriesOf(tm);
        System.assertEquals(1, mine.size(), 'not the ATM trunk request, although Tara may read that trunk');
        System.assertEquals(fromCoOwner.Id, mine[0].id);
        System.assertEquals('DP-THROMB', mine[0].lines[0].productCode);
        System.assertEquals(1, mine[0].lines[0].quantity.intValue());

        List<demo_p_DeliveryController.Delivery> alex = deliveriesOf(atm);
        System.assertEquals(1, alex.size());
        System.assertEquals(atms.Id, alex[0].id);
        System.assertEquals(0, deliveriesOf(cs).size(), 'raising from CS\'s ESS does not make it CS\'s delivery');
        System.assertEquals(0, deliveriesOf(ad).size(), 'no trunk, no deliveries');
    }

    /** Shipped / received before the stamps existed: the card falls back to the last change. */
    @IsTest
    static void legacyRequestWithoutStamps() {
        User tm = u('dptm');
        ProductRequest pr = request(TM_TRUNK, tm, new List<String>{ 'DP-ASP6F', 'DP-ASP6F' });
        Test.setCreatedDate(pr.Id, daysAgo(tm, 6));
        update new ProductRequest(Id = pr.Id, Status = 'In Progress'); // as the old ship() did
        demo_p_DeliveryController.Delivery d = find(deliveriesOf(tm), pr.Id);
        System.assertNotEquals(null, d);
        System.assertEquals('Shipped', d.status);
        System.assertEquals(today(tm), d.stepDate);
        System.assertEquals(2, d.lines[0].quantity.intValue());
    }

    /** Back Office Ship with a tracking number: digits only, back office only. */
    @IsTest
    static void backOfficeTrackingNumber() {
        User tm = u('dptm'), bo = u('dpbo');
        ProductRequest ok = request(TM_TRUNK, tm, new List<String>{ 'DP-GS8F' });
        ProductRequest bad = request(TM_TRUNK, tm, new List<String>{ 'DP-GS8F' });
        ProductRequest plain = request(TM_TRUNK, tm, new List<String>{ 'DP-GS8F' });
        Test.startTest();
        System.runAs(tm) {
            try {
                demo_p_ReplenishmentController.actWithTracking(ok.Id, 'SHIP', '552109371046');
                System.assert(false, 'a rep cannot ship');
            } catch (AuraHandledException e) {
                System.assert(e.getMessage().contains('back office'), e.getMessage());
            }
        }
        System.runAs(bo) {
            try {
                demo_p_ReplenishmentController.actWithTracking(bad.Id, 'SHIP', '5521-0937');
                System.assert(false, 'digits only');
            } catch (AuraHandledException e) {
                System.assert(e.getMessage().contains('digits only'), e.getMessage());
            }
            System.assertEquals('In Progress', demo_p_ReplenishmentController.actWithTracking(ok.Id, 'SHIP', '552109371046'));
            System.assertEquals('In Progress', demo_p_ReplenishmentController.act(plain.Id, 'SHIP'));
        }
        Test.stopTest();
        System.assertEquals('Submitted', stamps(bad.Id).Status, 'a bad tracking number ships nothing');
        System.assertEquals(null, stamps(bad.Id).demo_p_Tracking_Number__c);
        System.assertEquals('552109371046', stamps(ok.Id).demo_p_Tracking_Number__c);
        System.assertEquals(null, stamps(plain.Id).demo_p_Tracking_Number__c);
        System.assertNotEquals(null, stamps(plain.Id).demo_p_Shipped_On__c);
    }

    @IsTest
    static void cleanTracking() {
        System.assertEquals(null, demo_p_ReplenishmentService.cleanTracking(null));
        System.assertEquals(null, demo_p_ReplenishmentService.cleanTracking('   '));
        System.assertEquals('771244093381', demo_p_ReplenishmentService.cleanTracking('7712 4409 3381'));
        System.assertEquals('1'.repeat(40), demo_p_ReplenishmentService.cleanTracking('1'.repeat(40)));
        for (String bad : new List<String>{ '1'.repeat(41), 'ABC123', '7712-4409', '１２３' }) {
            try {
                demo_p_ReplenishmentService.cleanTracking(bad);
                System.assert(false, 'rejected: ' + bad);
            } catch (demo_p_Config.DemoException e) {
                System.assert(e.getMessage().startsWith('Tracking number'), e.getMessage());
            }
        }
    }
}
