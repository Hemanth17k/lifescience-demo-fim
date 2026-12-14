trigger demo_p_VisitTrigger on Visit (before insert, before update, after insert, after update) {
    if (!demo_p_Config.triggersOn()) return;
    demo_p_VisitTriggerHandler.run();
}
