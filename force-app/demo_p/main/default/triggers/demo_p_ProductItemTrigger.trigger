trigger demo_p_ProductItemTrigger on ProductItem (before insert) {
    if (!demo_p_Config.triggersOn()) return;
    demo_p_InventoryService.beforeProductItemInsert(Trigger.new);
}
