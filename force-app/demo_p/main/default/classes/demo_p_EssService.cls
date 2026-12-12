/**
 * demo_p lightweight FIM demo, Stage 4: ESS helpers (Order on create, reasons, SAP panel text).
 */
public without sharing class demo_p_EssService {
    public static final Set<String> OPEN = new Set<String>{ 'New', 'Incomplete' };
    public static final String DEFAULT_REASON = 'Invoice at Best Price - Charge';
    /** Product2.demo_p_Catalog_Number__c of the placeholder product for unmatched barcodes: never replenished, priced by Billing. */
    public static final String UNKNOWN_CATALOG = 'UNKNOWN';
    public static final Set<String> NO_CHARGE = new Set<String>{
        'Opened/Unused - No Charge', 'Complaint - No Charge', 'Demo In Field (Non-sterile use)', 'Evaluation - No Charge' };
    public static final Set<String> NEEDS_APPROVAL = new Set<String>{
        'Opened/Unused - No Charge', 'Demo In Field (Non-sterile use)', 'Evaluation - No Charge' };

    static final String BILLING_DAY = Schema.SObjectType.Order.fields.getMap().containsKey('blng__billingdayofmonth__c') ? 'blng__BillingDayOfMonth__c' : null;

    public static Boolean isNoCharge(String reason) { return NO_CHARGE.contains(reason); }

    public static void beforeInsert(List<Visit> visits) {
        for (Visit v : visits) {
            if (String.isBlank(v.demo_p_ESS_Status__c)) v.demo_p_ESS_Status__c = 'New';
            if (v.VisitTypeId == null) v.VisitTypeId = demo_p_Config.essWorkTypeId();
            if (v.PlannedVisitStartTime == null) v.PlannedVisitStartTime = System.now();
            // Visit Date (date only): the planned start's day in the creating user's time zone when not given
            if (v.demo_p_Visit_Date__c == null) v.demo_p_Visit_Date__c = v.PlannedVisitStartTime.date();
            defaultVisitor(v);
        }
    }

    /** Before insert (ESS and Audit): standard Visitor = the visit owner (the rep) when blank. Visitor can't hold a queue, so a Group owner is skipped. */
    public static void defaultVisitor(Visit v) {
        if (v.VisitorId != null) return;
        Id owner = v.OwnerId != null ? v.OwnerId : UserInfo.getUserId();
        if (owner.getSObjectType() == User.SObjectType) v.VisitorId = owner;
    }

    /** One Draft Order per new ESS (Standard Price Book). demo_p_Visit__c is set on insert, so other demos' Order flow skips it. */
    public static void createOrders(List<Visit> visits) {
        Id pb = standardPricebookId();
        Id rt = demo_p_Config.rtId('Order', 'demo_p_ESS');
        List<Order> orders = new List<Order>();
        for (Visit v : visits) {
            Order o = new Order(AccountId = v.AccountId, EffectiveDate = Date.today(), Status = 'Draft', Pricebook2Id = pb,
                                demo_p_Visit__c = v.Id, OwnerId = v.OwnerId);
            o.put('RecordTypeId', rt);
            // Billing's rules need a billing day; other demos' flow sets it but skips our Orders, so we set the same default
            if (BILLING_DAY != null) o.put(BILLING_DAY, '1');
            orders.add(o);
        }
        insert orders;
        List<Visit> links = new List<Visit>();
        for (Order o : orders) links.add(new Visit(Id = o.demo_p_Visit__c, demo_p_Order__c = o.Id));
        demo_p_EssLock.withBypass(links);
    }

    public static Id standardPricebookId() {
        if (Test.isRunningTest()) return Test.getStandardPricebookId();
        return [SELECT Id FROM Pricebook2 WHERE IsStandard = true LIMIT 1].Id;
    }

    /** Appends one time-stamped line per message to the SAP panel text. */
    public static String appendSap(String existing, List<String> messages) {
        String t = System.now().format('HH:mm');
        List<String> out = new List<String>();
        if (String.isNotBlank(existing)) out.add(existing);
        for (String m : messages) out.add(t + '  ' + m);
        return String.join(out, '\n').right(131000);
    }
}
