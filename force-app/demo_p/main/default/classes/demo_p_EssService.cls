/**
 * demo_p lightweight FIM demo, Stage 4: ESS helpers (the ESS Order, reasons, SAP panel text).
 * The Order is made right after the create request (2026-12-13, demo_p_EssOrderJob → ensureOrders), not inside it.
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

    /** SAP panel notes about the ESS Order; the hub reads ORDER_FAILED back (orderProblem) to show the failure and Try again. */
    public static final String ORDER_FAILED = 'ESS order not created';
    public static final String ORDER_CREATED = 'ESS order created';
    /** ensureOrders: another transaction holds the Visit while it makes the Order (that save can stall 7–30 s). Not a failure. */
    public static final String ORDER_BUSY = 'busy';
    public static final String ORDER_NOT_READY = 'This ESS is still being prepared. Open it again in a moment, then submit.';
    @TestVisible static Boolean failOrdersForTest = false;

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

    /**
     * One Draft Order per ESS Visit (Standard Price Book), linked on Visit.demo_p_Order__c and shared with the co-owners.
     * Called by demo_p_EssOrderJob right after the create request, by the hub's Try again (demo_p_EssController.retryOrder)
     * and by tests. Idempotent, so a second run, a retry or an Order made elsewhere never gives a Visit two Orders:
     *  - the Visits are locked first (FOR UPDATE): the job, a Try again and a co-owner change on the same ESS run one at a time
     *    (demo_p_EssSharingService takes the same lock);
     *  - a Visit that already has its Order is skipped; an Order that already points at the Visit (demo_p_Visit__c) is linked
     *    instead of making a second one.
     * A failed insert is written to the SAP panel (ORDER_FAILED) and the ESS can still be created; the hub offers Try again.
     * Returns visitId -> problem for the Visits left without an Order (ORDER_BUSY: another transaction holds the Visit).
     * Never throws.
     */
    public static Map<Id, String> ensureOrders(Set<Id> visitIds) {
        Map<Id, String> problems = new Map<Id, String>();
        Boolean locked = false;
        try {
            List<Visit> visits = [SELECT Id, OwnerId, AccountId, RecordTypeId, demo_p_Order__c, demo_p_SAP_Log__c
                                  FROM Visit WHERE Id IN :visitIds FOR UPDATE];
            locked = true;
            makeOrders(visits, problems);
        } catch (Exception e) {
            // not locked: the lock wait (~10 s) ran out while the job or a Try again saves this ESS's Order
            String p = locked ? ORDER_FAILED + ' (' + e.getMessage().left(80) + ')' : ORDER_BUSY;
            for (Id vId : visitIds) if (!problems.containsKey(vId)) problems.put(vId, p);
        }
        return problems;
    }

    static void makeOrders(List<Visit> visits, Map<Id, String> problems) {
        Map<Id, Visit> todo = new Map<Id, Visit>();
        for (Visit v : visits) if (v.demo_p_Order__c == null && demo_p_Config.isEssVisit(v)) todo.put(v.Id, v);
        if (todo.isEmpty()) return;
        // an Order already made for the Visit (an earlier run whose link failed, or anything else) is linked, not duplicated
        Map<Id, Id> orderByVisit = new Map<Id, Id>();
        for (Order o : [SELECT Id, demo_p_Visit__c FROM Order WHERE demo_p_Visit__c IN :todo.keySet() ORDER BY CreatedDate, Id]) {
            if (!orderByVisit.containsKey(o.demo_p_Visit__c)) orderByVisit.put(o.demo_p_Visit__c, o.Id);
        }
        List<Order> orders = new List<Order>();
        for (Visit v : todo.values()) if (!orderByVisit.containsKey(v.Id)) orders.add(newOrder(v));
        List<Database.SaveResult> res = Database.insert(orders, false);
        for (Integer i = 0; i < res.size(); i++) {
            Id vId = orders[i].demo_p_Visit__c;
            if (res[i].isSuccess()) orderByVisit.put(vId, res[i].getId());
            else problems.put(vId, ORDER_FAILED + ' (' + res[i].getErrors()[0].getMessage().left(80) + ')');
        }
        // link, and the SAP panel: the failure, or "created" when the panel showed a failure before
        List<Visit> upd = new List<Visit>();
        for (Visit v : todo.values()) {
            List<String> note = new List<String>();
            if (problems.containsKey(v.Id)) note.add(problems.get(v.Id));
            else if (orderProblem(v.demo_p_SAP_Log__c) != null) note.add(ORDER_CREATED);
            Visit u = new Visit(Id = v.Id, demo_p_Order__c = orderByVisit.get(v.Id));
            if (!note.isEmpty()) u.demo_p_SAP_Log__c = appendSap(v.demo_p_SAP_Log__c, note);
            upd.add(u);
        }
        demo_p_EssLock.withBypass(upd);
        // co-owners added before the Order existed only got the Visit share
        demo_p_EssSharingService.shareOrders(orderByVisit);
    }

    /** demo_p_Visit__c is set on insert, so other demos' Order flow skips it. */
    @TestVisible static Order newOrder(Visit v) {
        Order o = new Order(AccountId = v.AccountId, EffectiveDate = Date.today(), Status = 'Draft',
                            Pricebook2Id = standardPricebookId(), demo_p_Visit__c = v.Id, OwnerId = v.OwnerId);
        if (failOrdersForTest) { o.AccountId = null; o.EffectiveDate = null; } // both required: the insert fails like a rejected Order
        o.put('RecordTypeId', demo_p_Config.rtId('Order', 'demo_p_ESS'));
        // Billing's rules need a billing day; other demos' flow sets it but skips our Orders, so we set the same default
        if (BILLING_DAY != null) o.put(BILLING_DAY, '1');
        return o;
    }

    /** The last ESS order failure on the SAP panel ("ESS order not created (…)"), or null: none, or the Order was made after it. */
    public static String orderProblem(String sapLog) {
        if (String.isBlank(sapLog)) return null;
        List<String> lines = sapLog.split('\n');
        for (Integer i = lines.size() - 1; i >= 0; i--) {
            if (lines[i].contains(ORDER_CREATED)) return null;
            if (lines[i].contains(ORDER_FAILED)) return lines[i].substring(lines[i].indexOf(ORDER_FAILED));
        }
        return null;
    }

    /** Before update: no submit before the ESS has its Order (the hub only submits with lines, which need it; this covers other edits). */
    public static void requireOrderOnSubmit(List<Visit> visits, Map<Id, Visit> olds) {
        for (Visit v : visits) {
            if (v.demo_p_ESS_Status__c == 'Submitted' && v.demo_p_Order__c == null && OPEN.contains(olds.get(v.Id).demo_p_ESS_Status__c)) {
                v.addError(ORDER_NOT_READY);
            }
        }
    }

    static Id stdPricebook; // one query per transaction (newOrder runs once per Visit)
    public static Id standardPricebookId() {
        if (stdPricebook == null) stdPricebook = Test.isRunningTest() ? Test.getStandardPricebookId() : [SELECT Id FROM Pricebook2 WHERE IsStandard = true LIMIT 1].Id;
        return stdPricebook;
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
