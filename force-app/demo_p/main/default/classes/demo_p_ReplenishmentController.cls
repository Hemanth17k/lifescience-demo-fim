/**
 * demo_p lightweight FIM demo, Stage 5 §5.4: Ship / Receive action on a replenishment request (back office).
 * Submitted --Ship--> In Progress ("In transit") --Receive--> Received (new stock rows in the trunk, bell to the rep).
 */
public with sharing class demo_p_ReplenishmentController {

    public class State {
        @AuraEnabled public Boolean allowed = false;
        @AuraEnabled public Boolean isReplenishment = false;
        @AuraEnabled public String status;
        @AuraEnabled public String requestNumber;
        @AuraEnabled public String destination;
        @AuraEnabled public Integer units = 0;
        @AuraEnabled public Boolean canShip = false;
        @AuraEnabled public Boolean canReceive = false;
    }

    @AuraEnabled
    public static State getState(Id requestId) {
        try {
            State s = new State();
            List<ProductRequest> prs = [SELECT Id, Status, ProductRequestNumber, DestinationLocation.Name, RecordType.DeveloperName,
                                        (SELECT Id FROM ProductRequestLineItems) FROM ProductRequest WHERE Id = :requestId];
            if (prs.isEmpty()) return s;
            ProductRequest pr = prs[0];
            s.isReplenishment = pr.RecordType.DeveloperName == 'demo_p_Replenishment';
            s.status = pr.Status;
            s.requestNumber = pr.ProductRequestNumber;
            s.destination = pr.DestinationLocation.Name;
            s.units = pr.ProductRequestLineItems.size();
            s.allowed = FeatureManagement.checkPermission('demo_p_Back_Office') && s.isReplenishment;
            s.canShip = s.allowed && pr.Status == 'Submitted';
            s.canReceive = s.allowed && pr.Status == 'In Progress';
            return s;
        } catch (Exception e) {
            throw aura(e);
        }
    }

    @AuraEnabled
    public static String act(Id requestId, String action) { return actWithTracking(requestId, action, null); }

    /** act() with the carrier tracking number for SHIP (the ESS Back Office action; optional, digits only). RECEIVE ignores it. */
    public static String actWithTracking(Id requestId, String action, String trackingNumber) {
        try {
            State s = getState(requestId);
            if (!s.allowed) throw new demo_p_Config.DemoException('Only back office can ship or receive replenishment.');
            if (action == 'SHIP' && s.canShip) demo_p_ReplenishmentService.ship(new Set<Id>{ requestId }, trackingNumber);
            else if (action == 'RECEIVE' && s.canReceive) demo_p_ReplenishmentService.receive(new Set<Id>{ requestId });
            else throw new demo_p_Config.DemoException('That step is not possible while the request is ' + s.status + '.');
            return [SELECT Status FROM ProductRequest WHERE Id = :requestId].Status;
        } catch (AuraHandledException e) {
            throw e;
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
