/**
 * demo_p lightweight FIM demo, Stages 4-5: replenishment ProductRequests.
 * raise: one request per stock owner's trunk, one line per unit (also for lines not found in TS Inventory: the stock owner
 * defaults to the visit owner, so those go to the rep's trunk). ship / receive: back office (or the scenario job).
 */
public without sharing class demo_p_ReplenishmentService {

    /** Lines must carry Product2Id, OrderId, demo_p_Stock_Owner__c. Returns visitId -> SAP panel messages. */
    public static Map<Id, List<String>> raise(List<OrderItem> lines, Map<Id, Id> visitByOrder, String note) {
        Map<Id, List<String>> sap = new Map<Id, List<String>>();
        if (lines.isEmpty()) return sap;
        Set<Id> owners = new Set<Id>();
        for (OrderItem l : lines) owners.add(l.demo_p_Stock_Owner__c);
        Map<Id, Id> trunkByRep = trunksByRep(owners);
        Id prRt = demo_p_Config.rtId('ProductRequest', 'demo_p_Replenishment');
        Id lineRt = demo_p_Config.rtId('ProductRequestLineItem', 'demo_p_Replenishment');

        Map<String, ProductRequest> prByKey = new Map<String, ProductRequest>();
        Map<String, List<OrderItem>> linesByKey = new Map<String, List<OrderItem>>();
        Map<Id, Integer> noTrunk = new Map<Id, Integer>();
        for (OrderItem l : lines) {
            Id trunk = trunkByRep.get(l.demo_p_Stock_Owner__c);
            Id visitId = visitByOrder.get(l.OrderId);
            if (trunk == null) { // never silently: the line asked for replenishment
                noTrunk.put(visitId, (noTrunk.containsKey(visitId) ? noTrunk.get(visitId) : 0) + 1);
                continue;
            }
            String k = visitId + '|' + trunk;
            if (!prByKey.containsKey(k)) {
                // owned by the trunk's rep, so they see it (in transit) even when the AD or a co-owner's ESS raised it
                ProductRequest pr = new ProductRequest(Status = 'Submitted', DestinationLocationId = trunk, demo_p_Visit__c = visitId,
                                                       NeedByDate = Datetime.now().addDays(3), OwnerId = l.demo_p_Stock_Owner__c);
                pr.put('RecordTypeId', prRt);
                prByKey.put(k, pr);
                linesByKey.put(k, new List<OrderItem>());
            }
            linesByKey.get(k).add(l);
        }
        insert prByKey.values();
        List<ProductRequestLineItem> items = new List<ProductRequestLineItem>();
        for (String k : prByKey.keySet()) {
            for (OrderItem l : linesByKey.get(k)) {
                ProductRequestLineItem i = new ProductRequestLineItem(ParentId = prByKey.get(k).Id, Product2Id = l.Product2Id, QuantityRequested = 1,
                    DestinationLocationId = prByKey.get(k).DestinationLocationId, Status = 'Submitted', demo_p_Order_Product__c = l.Id);
                i.put('RecordTypeId', lineRt);
                items.add(i);
            }
        }
        insert items;
        Map<Id, ProductRequest> numbers = new Map<Id, ProductRequest>([SELECT Id, ProductRequestNumber FROM ProductRequest WHERE Id IN :prByKey.values()]);
        for (String k : prByKey.keySet()) {
            ProductRequest pr = prByKey.get(k);
            Id visitId = pr.demo_p_Visit__c;
            if (!sap.containsKey(visitId)) sap.put(visitId, new List<String>());
            Integer n = linesByKey.get(k).size();
            sap.get(visitId).add('Replenishment log created — ' + numbers.get(pr.Id).ProductRequestNumber + ' (' + n + (n == 1 ? ' line' : ' lines')
                                 + (String.isBlank(note) ? '' : ', ' + note) + ')');
        }
        for (Id visitId : noTrunk.keySet()) {
            if (!sap.containsKey(visitId)) sap.put(visitId, new List<String>());
            Integer n = noTrunk.get(visitId);
            sap.get(visitId).add('Replenishment not requested — ' + n + (n == 1 ? ' line' : ' lines') + ': no trunk for the stock owner');
        }
        return sap;
    }

    public static Map<Id, Id> trunksByRep(Set<Id> reps) {
        Map<Id, Id> res = new Map<Id, Id>();
        for (Schema.Location l : [SELECT Id, demo_p_Rep__c FROM Location WHERE demo_p_Is_Demo__c = true AND LocationType = 'TRUNK'
                                  AND demo_p_Rep__c IN :reps ORDER BY CreatedDate]) {
            if (!res.containsKey(l.demo_p_Rep__c)) res.put(l.demo_p_Rep__c, l.Id);
        }
        return res;
    }

    /** Submitted -> In Progress ("In transit"). No tracking number from here (the scenario job). */
    @InvocableMethod(label='demo_p Ship replenishment' description='Marks demo_p replenishment requests as In Progress (in transit).')
    public static void shipInvocable(List<Id> requestIds) { ship(new Set<Id>(requestIds)); }

    public static void ship(Set<Id> requestIds) { ship(requestIds, null); }

    /**
     * Submitted -> In Progress, stamps Shipped On (My Delivery) and stores the optional carrier tracking number
     * (digits only, spaces ignored; blank = none).
     */
    public static void ship(Set<Id> requestIds, String trackingNumber) {
        String tracking = cleanTracking(trackingNumber);
        List<ProductRequest> prs = [SELECT Id FROM ProductRequest WHERE Id IN :requestIds AND Status = 'Submitted'
                                    AND RecordType.DeveloperName = 'demo_p_Replenishment'];
        Datetime now = Datetime.now();
        for (ProductRequest pr : prs) {
            pr.Status = 'In Progress';
            pr.demo_p_Shipped_On__c = now;
            if (tracking != null) pr.demo_p_Tracking_Number__c = tracking;
        }
        update prs;
    }

    /** Tracking number as stored: null when blank; spaces removed; otherwise digits only, at most 40. */
    public static String cleanTracking(String raw) {
        if (String.isBlank(raw)) return null;
        String t = raw.deleteWhitespace();
        if (!Pattern.matches('[0-9]+', t)) throw new demo_p_Config.DemoException('Tracking number: digits only.');
        if (t.length() > 40) throw new demo_p_Config.DemoException('Tracking number: 40 digits at most.');
        return t;
    }

    /**
     * In Progress -> Received: one new stock row per line in the destination trunk; bell to the rep. Stamps Delivered On
     * (My Delivery); straight from Submitted it also stamps Shipped On when that is empty.
     */
    public static void receive(Set<Id> requestIds) {
        List<ProductRequest> prs = [SELECT Id, Status, demo_p_Shipped_On__c, DestinationLocationId, DestinationLocation.demo_p_Rep__c,
                                    (SELECT Id, Product2Id, Product2.demo_p_Is_Serialized__c FROM ProductRequestLineItems)
                                    FROM ProductRequest WHERE Id IN :requestIds AND Status IN ('Submitted', 'In Progress')
                                    AND RecordType.DeveloperName = 'demo_p_Replenishment'];
        if (prs.isEmpty()) return;
        Datetime now = Datetime.now();
        for (ProductRequest pr : prs) {
            if (pr.Status == 'Submitted' && pr.demo_p_Shipped_On__c == null) pr.demo_p_Shipped_On__c = now;
            pr.demo_p_Delivered_On__c = now;
        }
        String stamp = System.now().format('yyMMdd');
        Integer n = [SELECT COUNT() FROM demo_p_Non_Serialized_Product__c WHERE CreatedDate = TODAY];
        List<demo_p_Non_Serialized_Product__c> rows = new List<demo_p_Non_Serialized_Product__c>();
        List<ProductRequestLineItem> items = new List<ProductRequestLineItem>();
        for (ProductRequest pr : prs) {
            pr.Status = 'Received';
            for (ProductRequestLineItem i : pr.ProductRequestLineItems) {
                n++;
                Boolean serial = i.Product2.demo_p_Is_Serialized__c == true;
                String seq = stamp + String.valueOf(n).leftPad(3, '0'); // no hyphens in lots / serials, e.g. R261211001
                rows.add(new demo_p_Non_Serialized_Product__c(demo_p_Location__c = pr.DestinationLocationId, demo_p_Product__c = i.Product2Id,
                    demo_p_Lot_Number__c = serial ? null : 'R' + seq, demo_p_Serial_Number__c = serial ? 'S' + seq : null,
                    demo_p_Expiration_Date__c = Date.today().addDays(365), demo_p_Quantity__c = 1, demo_p_Scenario__c = 'Replenishment'));
                items.add(new ProductRequestLineItem(Id = i.Id, Status = 'Received'));
            }
        }
        insert rows;
        update items;
        update prs;
        for (ProductRequest pr : prs) {
            Integer units = pr.ProductRequestLineItems.size();
            demo_p_Notify.bell(new Set<Id>{ pr.DestinationLocation.demo_p_Rep__c }, 'Replenishment received — ' + units + (units == 1 ? ' unit' : ' units'),
                               'New stock is in your trunk.', pr.DestinationLocationId);
        }
    }
}
