trigger demo_p_StockTrigger on demo_p_Non_Serialized_Product__c (before insert, before update, after insert, after update, after delete, after undelete) {
    if (!demo_p_Config.triggersOn()) return;
    if (Trigger.isBefore) {
        demo_p_InventoryService.beforeStockSave(Trigger.new);
        return;
    }
    Set<Id> productItems = new Set<Id>();
    Set<Id> shareLocations = new Set<Id>();
    for (demo_p_Non_Serialized_Product__c r : (Trigger.isDelete ? Trigger.old : Trigger.new)) {
        productItems.add(r.demo_p_Product_Item__c);
        demo_p_Non_Serialized_Product__c old = Trigger.isUpdate ? Trigger.oldMap.get(r.Id) : null;
        if (old != null) productItems.add(old.demo_p_Product_Item__c);
        if (Trigger.isInsert || Trigger.isUndelete || (old != null && (old.demo_p_Location__c != r.demo_p_Location__c || old.OwnerId != r.OwnerId))) {
            shareLocations.add(r.demo_p_Location__c);
        }
    }
    demo_p_InventoryService.rollUpQuantities(productItems);
    demo_p_InventorySharingService.recompute(shareLocations);
}
