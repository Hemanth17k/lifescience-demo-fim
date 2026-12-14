/**
 * demo_p lightweight FIM demo, Stage 5 §5.3: the Back Office action on an ESS.
 * Offers only the moves valid now: Submitted -> PO Pending -> PO Processed -> ESS Closed; Discard (demo_p_Admin) from any status.
 * Moving to PO Pending while lines wait for the AD is allowed (D25). Discard changes no stock (since 2026-12-13 an ESS takes no
 * unit from a trunk; units taken by older ESSs are not put back).
 */
public with sharing class demo_p_EssBackOfficeController {

    public class Choice {
        @AuraEnabled public String value;
        @AuraEnabled public String label;
        @AuraEnabled public String help;
        @AuraEnabled public Boolean destructive = false;
        Choice(String value, String label, String help) { this.value = value; this.label = label; this.help = help; }
    }

    /** One replenishment request raised from this ESS (Ship / Receive here: no Product Request page needed). */
    public class Request {
        @AuraEnabled public Id id;
        @AuraEnabled public String requestNumber;
        @AuraEnabled public String status;
        @AuraEnabled public String destination;
        @AuraEnabled public Integer units;
        @AuraEnabled public String trackingNumber;
        @AuraEnabled public Boolean canShip = false;
        @AuraEnabled public Boolean canReceive = false;
    }

    public class State {
        @AuraEnabled public List<Request> requests = new List<Request>();
        @AuraEnabled public Boolean allowed = false;
        @AuraEnabled public String status;
        @AuraEnabled public Integer pendingLines = 0;
        @AuraEnabled public List<Choice> choices = new List<Choice>();
    }

    static Boolean isBackOffice() { return FeatureManagement.checkPermission('demo_p_Back_Office'); }
    static Boolean isAdmin() { return FeatureManagement.checkPermission('demo_p_Admin'); }

    @AuraEnabled
    public static State getState(Id visitId) {
        try {
            Visit v = visit(visitId);
            State s = new State();
            s.status = v.demo_p_ESS_Status__c;
            s.pendingLines = v.demo_p_Approval_Lines_Pending__c == null ? 0 : v.demo_p_Approval_Lines_Pending__c.intValue();
            s.allowed = isBackOffice();
            if (!s.allowed) return s;
            for (Choice c : choicesFor(v.demo_p_ESS_Status__c)) s.choices.add(c);
            for (ProductRequest pr : [SELECT Id, ProductRequestNumber, Status, DestinationLocation.Name, demo_p_Tracking_Number__c,
                                      (SELECT Id FROM ProductRequestLineItems)
                                      FROM ProductRequest WHERE demo_p_Visit__c = :visitId AND RecordType.DeveloperName = 'demo_p_Replenishment'
                                      ORDER BY CreatedDate]) {
                Request r = new Request();
                r.id = pr.Id;
                r.requestNumber = pr.ProductRequestNumber;
                r.status = pr.Status == 'In Progress' ? 'In transit' : pr.Status;
                r.destination = pr.DestinationLocation.Name;
                r.units = pr.ProductRequestLineItems.size();
                r.trackingNumber = pr.demo_p_Tracking_Number__c;
                r.canShip = pr.Status == 'Submitted';
                r.canReceive = pr.Status == 'In Progress';
                s.requests.add(r);
            }
            return s;
        } catch (Exception e) {
            throw aura(e);
        }
    }

    @AuraEnabled
    public static String apply(Id visitId, String choice) {
        try {
            if (!isBackOffice()) throw new demo_p_Config.DemoException('Only back office can do this.');
            Visit v = visit(visitId);
            Boolean ok = false;
            for (Choice c : choicesFor(v.demo_p_ESS_Status__c)) if (c.value == choice) ok = true;
            if (!ok) throw new demo_p_Config.DemoException('That step is not possible while the ESS is ' + v.demo_p_ESS_Status__c + '.');
            String next, sap;
            if (choice == 'PO_PENDING') { next = 'PO Pending'; sap = 'PO requested'; }
            else if (choice == 'PO_PROCESSED') { next = 'PO Processed'; sap = 'PO processed (SAP confirmation)'; }
            else if (choice == 'CLOSE') { next = 'ESS Closed'; sap = 'ESS closed by back office'; }
            else { next = 'Discard'; sap = 'ESS discarded — trunk stock unchanged'; }
            Elevated el = new Elevated();
            Visit upd = new Visit(Id = v.Id, demo_p_ESS_Status__c = next,
                                  demo_p_SAP_Log__c = demo_p_EssService.appendSap(v.demo_p_SAP_Log__c, new List<String>{ sap }));
            if (choice == 'DISCARD') {
                el.clearPending(v.demo_p_Order__c);
                upd.demo_p_Approval_Lines_Pending__c = 0;
            }
            el.save(upd);
            return next;
        } catch (Exception e) {
            throw aura(e);
        }
    }

    /**
     * Ship / Receive one replenishment request of this ESS (back office). trackingNumber: optional carrier tracking number
     * typed at Ship (digits only; the rep sees it on My Delivery). Receive ignores it.
     */
    @AuraEnabled
    public static String actOnRequest(Id visitId, Id requestId, String action, String trackingNumber) {
        try {
            if ([SELECT COUNT() FROM ProductRequest WHERE Id = :requestId AND demo_p_Visit__c = :visitId] == 0) {
                throw new demo_p_Config.DemoException('That request does not belong to this ESS.');
            }
        } catch (Exception e) {
            throw aura(e);
        }
        return demo_p_ReplenishmentController.actWithTracking(requestId, action, trackingNumber);
    }

    static List<Choice> choicesFor(String status) {
        List<Choice> res = new List<Choice>();
        if (status == 'Submitted') res.add(new Choice('PO_PENDING', 'Mark PO Pending', 'Ask SAP for the purchase order. Lines still waiting for the AD are not affected.'));
        if (status == 'PO Pending') res.add(new Choice('PO_PROCESSED', 'Mark PO Processed', 'SAP confirmed the purchase order.'));
        if (status == 'PO Processed') res.add(new Choice('CLOSE', 'Close ESS', 'Nothing more to do on this ESS.'));
        if (isAdmin() && status != 'Discard') {
            Choice d = new Choice('DISCARD', 'Discard ESS', 'Stops this ESS. Lines waiting for the AD become Not Required. Trunk stock is not changed.');
            d.destructive = true;
            res.add(d);
        }
        return res;
    }

    static Visit visit(Id visitId) {
        List<Visit> vs = [SELECT Id, demo_p_ESS_Status__c, demo_p_SAP_Log__c, demo_p_Order__c, demo_p_Approval_Lines_Pending__c
                          FROM Visit WHERE Id = :visitId AND RecordType.DeveloperName = 'demo_p_ESS'];
        if (vs.isEmpty()) throw new demo_p_Config.DemoException('ESS not found.');
        return vs[0];
    }

    /** Line and Visit writes bypass the ESS lock (back office is exempt anyway; the bypass also covers the line rules). */
    without sharing class Elevated {
        void clearPending(Id orderId) {
            List<OrderItem> lines = [SELECT Id FROM OrderItem WHERE OrderId = :orderId AND demo_p_Approval_Status__c = 'Pending'];
            for (OrderItem l : lines) l.demo_p_Approval_Status__c = 'Not Required';
            demo_p_EssLock.withBypass(lines);
        }
        void save(Visit v) { demo_p_EssLock.withBypass(new List<Visit>{ v }); }
    }

    static AuraHandledException aura(Exception e) {
        String msg = e instanceof DmlException ? ((DmlException) e).getDmlMessage(0) : e.getMessage();
        AuraHandledException a = new AuraHandledException(msg);
        a.setMessage(msg);
        return a;
    }
}
