/**
 * demo_p lightweight FIM demo, Stage 5 §5.2: the AD decides each line that asks for free replacement stock.
 * without sharing: the AD only has Read on the rep's lines; who may decide is checked here.
 *  - Approved: status Approved, line joins a replenishment request (destination = stock owner's trunk).
 *  - Rejected: status Rejected, replenish off, comment kept.
 * Pending is recounted from the lines; when it reaches 0 the rep gets a bell.
 */
public without sharing class demo_p_EssApprovalService {
    public static final Set<String> CLOSED = new Set<String>{ 'ESS Closed', 'Discard' };

    public class Decision {
        @AuraEnabled public Id lineId { get; set; }
        @AuraEnabled public Boolean approve { get; set; }
        @AuraEnabled public String comment { get; set; }
    }

    public class Result {
        @AuraEnabled public Integer approved = 0;
        @AuraEnabled public Integer rejected = 0;
        @AuraEnabled public Integer stillPending = 0;
    }

    /** The visit's approver, Back Office, or an Approver (AD) who can see the ESS. */
    public static Boolean canDecide(Visit v) {
        return v.demo_p_Approver__c == UserInfo.getUserId()
            || FeatureManagement.checkPermission('demo_p_Back_Office')
            || FeatureManagement.checkPermission('demo_p_Approver');
    }

    public static Result decide(Id visitId, List<Decision> decisions) {
        Visit v = [SELECT Id, OwnerId, demo_p_Approver__c, demo_p_ESS_Status__c, demo_p_SAP_Log__c, demo_p_Order__c
                   FROM Visit WHERE Id = :visitId];
        if (!canDecide(v)) throw new demo_p_Config.DemoException('Only the approver or back office can decide these lines.');
        if (CLOSED.contains(v.demo_p_ESS_Status__c) || demo_p_EssService.OPEN.contains(v.demo_p_ESS_Status__c)) {
            throw new demo_p_Config.DemoException('This ESS is ' + v.demo_p_ESS_Status__c + '. Lines can be decided only after submit and before close.');
        }
        Map<Id, Decision> byLine = new Map<Id, Decision>();
        for (Decision d : (decisions == null ? new List<Decision>() : decisions)) {
            if (d != null && d.lineId != null && d.approve != null) byLine.put(d.lineId, d);
        }
        Result res = new Result();
        List<OrderItem> lines = [SELECT Id, OrderId, Product2Id, demo_p_Stock_Owner__c, demo_p_Approval_Status__c, demo_p_Replenish__c
                                 FROM OrderItem WHERE Id IN :byLine.keySet() AND OrderId = :v.demo_p_Order__c
                                 AND demo_p_Approval_Status__c = 'Pending'];
        List<OrderItem> approved = new List<OrderItem>();
        for (OrderItem l : lines) {
            Decision d = byLine.get(l.Id);
            l.demo_p_Approval_Comment__c = String.isBlank(d.comment) ? null : d.comment.trim().left(255);
            if (d.approve) {
                l.demo_p_Approval_Status__c = 'Approved';
                if (l.demo_p_Stock_Owner__c == null) l.demo_p_Stock_Owner__c = v.OwnerId;
                approved.add(l);
                res.approved++;
            } else {
                l.demo_p_Approval_Status__c = 'Rejected';
                l.demo_p_Replenish__c = false;
                res.rejected++;
            }
        }
        demo_p_EssLock.withBypass(lines);

        List<String> sap = new List<String>();
        String who = UserInfo.getName();
        if (!approved.isEmpty()) {
            Map<Id, List<String>> prSap = demo_p_ReplenishmentService.raise(approved, new Map<Id, Id>{ v.demo_p_Order__c => v.Id }, 'approved by ' + who);
            if (prSap.containsKey(v.Id)) sap.addAll(prSap.get(v.Id));
        }
        if (res.rejected > 0) sap.add('Replenishment not requested — ' + res.rejected + (res.rejected == 1 ? ' line' : ' lines') + ' rejected by ' + who);

        res.stillPending = [SELECT COUNT() FROM OrderItem WHERE OrderId = :v.demo_p_Order__c AND demo_p_Approval_Status__c = 'Pending'];
        if (!lines.isEmpty()) {
            demo_p_EssLock.withBypass(new List<Visit>{ new Visit(Id = v.Id, demo_p_Approval_Lines_Pending__c = res.stillPending,
                                                                 demo_p_SAP_Log__c = demo_p_EssService.appendSap(v.demo_p_SAP_Log__c, sap)) });
            if (res.stillPending == 0) {
                Integer a = 0, r = 0;
                for (OrderItem l : [SELECT demo_p_Approval_Status__c FROM OrderItem WHERE OrderId = :v.demo_p_Order__c
                                    AND demo_p_Approval_Status__c IN ('Approved', 'Rejected')]) {
                    if (l.demo_p_Approval_Status__c == 'Approved') a++; else r++;
                }
                demo_p_Notify.bell(new Set<Id>{ v.OwnerId }, 'AD decided: ' + a + ' approved, ' + r + ' rejected', null, v.Id);
            }
        }
        return res;
    }
}
