trigger demo_p_OrderItemTrigger on OrderItem (before insert, before update, before delete, after insert) {
    if (!demo_p_Config.triggersOn()) return;
    demo_p_EssLineHandler.run();
}
