/**
 * demo_p lightweight FIM demo, Stage 5: data and save for the AD decision card on the ESS page.
 * with sharing for reads (the AD sees team ESSs through the role hierarchy); decisions go to demo_p_EssApprovalService.
 * Not cacheable: the card always shows the current pending lines.
 */
public with sharing class demo_p_EssApprovalController {

    public class Row {
        @AuraEnabled public Id id;
        @AuraEnabled public String product;
        @AuraEnabled public String ident;
        @AuraEnabled public String reason;
        @AuraEnabled public String stockFrom;
        @AuraEnabled public Decimal listPrice;
    }

    public class State {
        @AuraEnabled public Boolean canDecide = false;
        @AuraEnabled public String status;
        @AuraEnabled public String repName;
        @AuraEnabled public List<Row> pending = new List<Row>();
    }

    @AuraEnabled
    public static State getPending(Id visitId) {
        try {
            State s = new State();
            List<Visit> vs = [SELECT Id, OwnerId, Owner.Name, demo_p_Approver__c, demo_p_ESS_Status__c, demo_p_Order__c FROM Visit WHERE Id = :visitId];
            if (vs.isEmpty() || vs[0].demo_p_Order__c == null) return s;
            Visit v = vs[0];
            s.status = v.demo_p_ESS_Status__c;
            s.repName = v.Owner.Name;
            s.canDecide = demo_p_EssApprovalService.canDecide(v) && !demo_p_EssApprovalService.CLOSED.contains(v.demo_p_ESS_Status__c)
                          && !demo_p_EssService.OPEN.contains(v.demo_p_ESS_Status__c);
            if (!s.canDecide) return s;
            Set<Id> owners = new Set<Id>();
            List<OrderItem> lines = [SELECT Id, Product2.Name, PricebookEntry.UnitPrice, demo_p_Lot_Number__c, demo_p_Serial_Number__c,
                                     demo_p_Reason__c, demo_p_Stock_Owner__c FROM OrderItem
                                     WHERE OrderId = :v.demo_p_Order__c AND demo_p_Approval_Status__c = 'Pending' ORDER BY CreatedDate, Id];
            for (OrderItem l : lines) owners.add(l.demo_p_Stock_Owner__c);
            Map<Id, User> users = new Map<Id, User>([SELECT Id, Name FROM User WHERE Id IN :owners]);
            for (OrderItem l : lines) {
                Row r = new Row();
                r.id = l.Id;
                r.product = l.Product2.Name;
                r.ident = String.isNotBlank(l.demo_p_Serial_Number__c) ? 'SN ' + l.demo_p_Serial_Number__c : 'Lot ' + l.demo_p_Lot_Number__c;
                r.reason = l.demo_p_Reason__c;
                r.stockFrom = users.containsKey(l.demo_p_Stock_Owner__c) ? users.get(l.demo_p_Stock_Owner__c).Name + ' trunk' : v.Owner.Name + ' trunk';
                r.listPrice = l.PricebookEntry.UnitPrice;
                s.pending.add(r);
            }
            return s;
        } catch (Exception e) {
            throw aura(e);
        }
    }

    @AuraEnabled
    public static demo_p_EssApprovalService.Result decide(Id visitId, List<demo_p_EssApprovalService.Decision> decisions) {
        try {
            // the caller must be able to see the ESS (with sharing) before the service acts on it
            if ([SELECT COUNT() FROM Visit WHERE Id = :visitId] == 0) throw new demo_p_Config.DemoException('ESS not found.');
            return demo_p_EssApprovalService.decide(visitId, decisions);
        } catch (Exception e) {
            throw aura(e);
        }
    }

    static AuraHandledException aura(Exception e) {
        String msg = e instanceof DmlException ? ((DmlException) e).getDmlMessage(0) : e.getMessage();
        AuraHandledException a = new AuraHandledException(msg);
        a.setMessage(msg);
        return a;
    }
}
