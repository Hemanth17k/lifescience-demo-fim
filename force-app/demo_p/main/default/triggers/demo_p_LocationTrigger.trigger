trigger demo_p_LocationTrigger on Location (before insert, before update, after insert, after update) {
    if (!demo_p_Config.triggersOn()) return;
    List<Schema.Location> ours = new List<Schema.Location>();
    for (Schema.Location l : Trigger.new) if (l.demo_p_Is_Demo__c) ours.add(l);
    if (ours.isEmpty()) return;
    if (Trigger.isBefore) {
        demo_p_InventoryService.beforeLocationSave(ours);
        return;
    }
    Set<Id> recompute = new Set<Id>();
    Map<Id, Schema.Location> ownerChanged = new Map<Id, Schema.Location>();
    for (Schema.Location l : ours) {
        Schema.Location old = Trigger.isUpdate ? (Schema.Location) Trigger.oldMap.get(l.Id) : null;
        if (old == null || old.OwnerId != l.OwnerId || old.demo_p_Account__c != l.demo_p_Account__c || old.LocationType != l.LocationType) recompute.add(l.Id);
        if (old != null && old.OwnerId != l.OwnerId) ownerChanged.put(l.Id, l);
    }
    demo_p_InventoryService.cascadeLocationOwner(ownerChanged);
    demo_p_InventorySharingService.recompute(recompute);
}
